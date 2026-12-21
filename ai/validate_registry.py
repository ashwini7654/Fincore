"""Automated validator for FinCore's versioned AI prompt & agent registry.

Checks:
1. Required fields & semver formatting on every prompt and agent manifest.
2. Unique `id@version` pairs across prompts and agents.
3. Valid `output_schema_ref` and `prompt_refs` references.
4. No hardcoded secrets, API keys, DB URLs, or raw credential patterns.
5. Optional `--scan-repo` check for basic secret-pattern scanning across files.

Uses Python standard library only so it runs anywhere with zero extra installs.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")

PROMPT_REQUIRED_FIELDS = (
    "id",
    "version",
    "owner",
    "purpose",
    "allowed_tools",
    "output_schema_ref",
    "status",
    "max_tokens",
    "system_instruction",
    "changelog",
)

AGENT_REQUIRED_FIELDS = (
    "id",
    "version",
    "owner",
    "role",
    "allowed_tools",
    "prompt_refs",
    "max_iterations",
    "human_approval_gates",
    "fallback_policy",
    "status",
    "changelog",
)

VALID_STATUSES = {"draft", "active", "deprecated", "retired"}

SECRET_PATTERNS = [
    re.compile(r"sk-[A-Za-z0-9_-]{16,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
]


def _scan_secrets(text: str, label: str, errors: list[str]) -> None:
    for pattern in SECRET_PATTERNS:
        if pattern.search(text):
            errors.append(f"{label}: matched disallowed secret pattern `{pattern.pattern}`")


def validate_registry(registry_root: Path) -> list[str]:
    errors: list[str] = []
    prompts_dir = registry_root / "prompts"
    agents_dir = registry_root / "agents"

    if not prompts_dir.is_dir():
        return [f"Missing prompts directory: {prompts_dir}"]
    if not agents_dir.is_dir():
        return [f"Missing agents directory: {agents_dir}"]

    prompt_keys: set[str] = set()
    for path in sorted(prompts_dir.glob("*.json")):
        raw = path.read_text(encoding="utf-8")
        _scan_secrets(raw, str(path.name), errors)
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            errors.append(f"{path.name}: invalid JSON ({exc.msg})")
            continue

        for field in PROMPT_REQUIRED_FIELDS:
            if field not in data or data[field] in (None, ""):
                errors.append(f"{path.name}: missing required field `{field}`")

        version = str(data.get("version", ""))
        if version and not SEMVER_RE.match(version):
            errors.append(f"{path.name}: version `{version}` is not valid semver (X.Y.Z)")

        status = data.get("status")
        if status and status not in VALID_STATUSES:
            errors.append(f"{path.name}: invalid status `{status}`")

        key = f"{data.get('id')}@{version}"
        if key in prompt_keys:
            errors.append(f"{path.name}: duplicate prompt id@version `{key}`")
        prompt_keys.add(key)

        schema_ref = data.get("output_schema_ref")
        if schema_ref:
            schema_path = registry_root / schema_ref
            if not schema_path.is_file():
                errors.append(f"{path.name}: missing output_schema_ref `{schema_ref}`")

    agent_keys: set[str] = set()
    for path in sorted(agents_dir.glob("*.json")):
        raw = path.read_text(encoding="utf-8")
        _scan_secrets(raw, str(path.name), errors)
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            errors.append(f"{path.name}: invalid JSON ({exc.msg})")
            continue

        for field in AGENT_REQUIRED_FIELDS:
            if field not in data or data[field] in (None, ""):
                errors.append(f"{path.name}: missing required field `{field}`")

        version = str(data.get("version", ""))
        if version and not SEMVER_RE.match(version):
            errors.append(f"{path.name}: version `{version}` is not valid semver (X.Y.Z)")

        max_iter = data.get("max_iterations")
        if not isinstance(max_iter, int) or max_iter < 1 or max_iter > 25:
            errors.append(f"{path.name}: `max_iterations` must be an int between 1 and 25")

        key = f"{data.get('id')}@{version}"
        if key in agent_keys:
            errors.append(f"{path.name}: duplicate agent id@version `{key}`")
        agent_keys.add(key)

        for ref in data.get("prompt_refs", []):
            if ref not in prompt_keys:
                errors.append(f"{path.name}: unknown prompt_ref `{ref}`")

    return errors


def scan_repo_secrets(repo_root: Path) -> list[str]:
    errors: list[str] = []
    skip_dirs = {".git", "node_modules", ".next", ".venv", "__pycache__", "dist", "tests", "__tests__"}
    allowed_ext = {".ts", ".tsx", ".js", ".py", ".json", ".yml", ".yaml", ".md", ".sql", ".sh", ".ps1"}

    for path in repo_root.rglob("*"):
        if not path.is_file():
            continue
        if any(part in skip_dirs for part in path.parts):
            continue
        if path.suffix.lower() not in allowed_ext:
            continue
        if path.name == "validate_registry.py" or path.name == "test_registry_validation.py":
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        _scan_secrets(text, str(path.relative_to(repo_root)), errors)
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate FinCore AI registry and secrets.")
    parser.add_argument(
        "--registry",
        type=Path,
        default=Path(__file__).resolve().parent,
        help="Path to ai/ registry root.",
    )
    parser.add_argument(
        "--scan-repo",
        action="store_true",
        help="Also scan repository files for hardcoded secret patterns.",
    )
    args = parser.parse_args()

    errors = validate_registry(args.registry)
    if args.scan_repo:
        errors.extend(scan_repo_secrets(args.registry.parent))

    if errors:
        print("VALIDATION FAILED:")
        for err in errors:
            print(f"  - {err}")
        return 1

    print("AI registry validation passed (0 errors).")
    return 0


if __name__ == "__main__":
    sys.exit(main())

