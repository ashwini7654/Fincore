import { randomUUID } from "node:crypto";

/**
 * Human-in-the-loop approval queue for consequential or irreversible
 * AI-proposed actions. Records EXACTLY what the agent proposed and which
 * authenticated human approved/rejected it.
 */

export type ApprovalStatus = "pending_approval" | "approved" | "rejected";

export interface AiActionProposal {
  id: string;
  tenantId: string;
  agentName: string;
  toolName: string;
  proposedArgs: Record<string, unknown>;
  proposedReason: string;
  requestedByUserId: string;
  requestedByRole: string;
  status: ApprovalStatus;
  createdAt: string;
  decidedByUserId?: string;
  decidedByRole?: string;
  decidedAt?: string;
  decisionNote?: string;
}

export class AiApprovalQueue {
  private proposals = new Map<string, AiActionProposal>();

  propose(input: {
    tenantId: string;
    agentName: string;
    toolName: string;
    proposedArgs: Record<string, unknown>;
    proposedReason: string;
    requestedByUserId: string;
    requestedByRole: string;
  }): AiActionProposal {
    const proposal: AiActionProposal = {
      id: `prop_${randomUUID().slice(0, 12)}`,
      ...input,
      status: "pending_approval",
      createdAt: new Date().toISOString(),
    };
    this.proposals.set(proposal.id, proposal);
    return proposal;
  }

  getById(id: string): AiActionProposal | null {
    return this.proposals.get(id) ?? null;
  }

  listByTenant(tenantId: string): AiActionProposal[] {
    return Array.from(this.proposals.values()).filter(
      (p) => p.tenantId === tenantId
    );
  }

  decide(params: {
    id: string;
    tenantId: string;
    decision: "approved" | "rejected";
    decidedByUserId: string;
    decidedByRole: string;
    decisionNote?: string;
  }):
    | { ok: true; proposal: AiActionProposal }
    | { ok: false; reason: "NOT_FOUND" | "ALREADY_DECIDED" } {
    const prop = this.proposals.get(params.id);
    if (!prop || prop.tenantId !== params.tenantId) {
      return { ok: false, reason: "NOT_FOUND" };
    }
    if (prop.status !== "pending_approval") {
      return { ok: false, reason: "ALREADY_DECIDED" };
    }
    prop.status = params.decision;
    prop.decidedByUserId = params.decidedByUserId;
    prop.decidedByRole = params.decidedByRole;
    prop.decidedAt = new Date().toISOString();
    prop.decisionNote = params.decisionNote;
    return { ok: true, proposal: prop };
  }
}

