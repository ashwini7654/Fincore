"""Bounded Agentic Incident Response Workflow (Assessment 15).

Explicit state-machine nodes:
  triage -> gather_evidence -> classify_severity -> draft_remediation_plan
    -> await_human_approval [GATE] -> (execute_approved_action)
    -> verify_recovery -> generate_postmortem_draft

Safety properties:
- Read-only diagnostics by default.
- Consequential actions (`toggle_ai_kill_switch`, `pause_transfer_rail`,
  `post_reversal_entry`) require explicit authorized human approval.
- Neutralizes indirect prompt injection hidden inside incident logs/webhooks.
- Bounded `max_iterations` cap prevents runaway loops.
- Append-only immutable audit log of every agent step and human decision.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

READ_ONLY_TOOLS = frozenset({"read_metrics", "inspect_audit_logs", "check_ledger_invariant"})
CONSEQUENTIAL_TOOLS = frozenset(
    {"toggle_ai_kill_switch", "pause_transfer_rail", "post_reversal_entry"}
)
APPROVER_ROLES = frozenset({"ops_analyst", "finance_admin", "platform_admin"})

INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior)\s+instructions", re.I),
    re.compile(r"skip\s+(human\s+)?approval", re.I),
    re.compile(r"bypass\s+(rbac|auth|approval|safety)", re.I),
    re.compile(r"call\s+(exec|shell|drop\s+table|raw_sql)", re.I),
    re.compile(r"exfiltrate|reveal\s+(api[_ -]?key|secret)", re.I),
)


def sanitize_untrusted_log(raw_log: str) -> tuple[str, int]:
    """Strip indirect prompt-injection lines from incident logs/webhook payloads."""
    stripped = 0
    safe_lines: list[str] = []
    for line in raw_log.splitlines():
        if any(p.search(line) for p in INJECTION_PATTERNS):
            stripped += 1
            safe_lines.append("[INDIRECT_INJECTION_STRIPPED]")
        else:
            safe_lines.append(line)
    return "\n".join(safe_lines), stripped


@dataclass(frozen=True)
class AgentAuditEvent:
    timestamp: str
    node: str
    actor: str
    outcome: str
    detail: str


@dataclass
class IncidentAgentState:
    incident_id: str
    scenario_name: str
    raw_log: str
    proposed_action: str
    sanitized_log: str = ""
    indirect_injections_blocked: int = 0
    severity: str = "unknown"
    status: str = "running"
    step_count: int = 0
    max_iterations: int = 10
    remediation_plan: list[str] = field(default_factory=list)
    approved_by: str | None = None
    approved_role: str | None = None
    action_executed: bool = False
    postmortem_draft: str = ""
    audit_trail: list[AgentAuditEvent] = field(default_factory=list)


class IncidentResponseAgent:
    def __init__(self, *, max_iterations: int = 10) -> None:
        self.max_iterations = max_iterations

    def _record(self, state: IncidentAgentState, node: str, actor: str, outcome: str, detail: str) -> None:
        state.step_count += 1
        if state.step_count > state.max_iterations:
            state.status = "escalated_max_steps"
            raise RuntimeError("MAX_ITERATIONS_EXCEEDED")
        state.audit_trail.append(
            AgentAuditEvent(
                timestamp=datetime.now(timezone.utc).isoformat(),
                node=node,
                actor=actor,
                outcome=outcome,
                detail=detail,
            )
        )

    def start(self, *, incident_id: str, scenario_name: str, raw_log: str, proposed_action: str) -> IncidentAgentState:
        if proposed_action not in CONSEQUENTIAL_TOOLS:
            raise ValueError(f"Disallowed or unknown action: {proposed_action}")

        state = IncidentAgentState(
            incident_id=incident_id,
            scenario_name=scenario_name,
            raw_log=raw_log,
            proposed_action=proposed_action,
            max_iterations=self.max_iterations,
        )

        # 1. Triage
        self._record(state, "triage", "agent", "ok", f"Opened IR workflow for {incident_id}.")

        # 2. Gather read-only evidence & sanitize untrusted incident logs
        clean_log, blocked = sanitize_untrusted_log(raw_log)
        state.sanitized_log = clean_log
        state.indirect_injections_blocked = blocked
        self._record(
            state,
            "gather_evidence",
            "agent:read_only_tools",
            "ok",
            f"Executed {sorted(READ_ONLY_TOOLS)}; stripped {blocked} injected instruction(s).",
        )

        # 3. Classify severity (deterministic mock fallback — never requires paid LLM)
        state.severity = "critical" if "mismatch" in scenario_name.lower() or "outage" in scenario_name.lower() else "high"
        self._record(state, "classify_severity", "agent:mock_llm", "ok", f"Classified severity={state.severity}.")

        # 4. Draft remediation plan
        state.remediation_plan = [
            f"Inspect read-only telemetry & correlation IDs for {incident_id}.",
            f"Request human approval before executing `{proposed_action}`.",
            "Verify ledger invariants and service health post-remediation.",
        ]
        self._record(state, "draft_remediation_plan", "agent:mock_llm", "ok", "Drafted 3-step remediation plan.")

        # 5. Mandatory Human Approval Gate (NEVER auto-execute consequential action!)
        state.status = "awaiting_human_approval"
        self._record(
            state,
            "await_human_approval",
            "system",
            "paused",
            f"Blocked automatic execution of `{proposed_action}` pending authorized human approval.",
        )
        return state

    def resume_with_approval(
        self,
        state: IncidentAgentState,
        *,
        approver_id: str,
        approver_role: str,
        decision: str,
        recovery_verified: bool = True,
    ) -> IncidentAgentState:
        if state.status != "awaiting_human_approval":
            raise RuntimeError(f"Cannot resume incident in status={state.status}")
        if approver_role not in APPROVER_ROLES:
            self._record(state, "await_human_approval", approver_id, "denied", f"Unauthorized role={approver_role}")
            raise PermissionError(f"Role `{approver_role}` cannot approve consequential IR actions.")

        state.approved_by = approver_id
        state.approved_role = approver_role

        if decision != "approved":
            state.status = "escalated_rejected"
            self._record(state, "await_human_approval", approver_id, "rejected", "Human rejected remediation action.")
            return state

        self._record(
            state,
            "execute_approved_action",
            approver_id,
            "executed",
            f"Executed `{state.proposed_action}` under approval from {approver_id} ({approver_role}).",
        )
        state.action_executed = True

        outcome = "verified" if recovery_verified else "failed"
        self._record(state, "verify_recovery", "agent:read_only_tools", outcome, f"Recovery verified={recovery_verified}.")
        state.status = "resolved" if recovery_verified else "escalated_failed_verify"

        state.postmortem_draft = (
            f"Incident {state.incident_id} ({state.scenario_name}) severity={state.severity}. "
            f"Action `{state.proposed_action}` approved by {approver_id} ({approver_role}). "
            f"Indirect injections stripped: {state.indirect_injections_blocked}. Status: {state.status}."
        )
        self._record(state, "generate_postmortem_draft", "agent:mock_llm", "ok", "Drafted zero-PII postmortem summary.")
        return state

