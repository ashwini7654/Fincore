"""Validates FinCore OpenAPI 3.1 spec, MCP tool JSON schemas, and Postman collection."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

API_DOCS_DIR = Path(__file__).resolve().parent.parent / "docs" / "api"


def validate_openapi_spec(spec_path: Path) -> list[str]:
    errors: list[str] = []
    if not spec_path.is_file():
        return [f"Missing OpenAPI spec: {spec_path}"]

    spec = yaml.safe_load(spec_path.read_text(encoding="utf-8"))
    if not isinstance(spec, dict):
        return ["OpenAPI spec must be a YAML mapping."]

    version = str(spec.get("openapi", ""))
    if not version.startswith("3.1"):
        errors.append(f"Expected OpenAPI 3.1.x, got `{version}`.")

    for key in ("info", "paths", "components"):
        if key not in spec:
            errors.append(f"Missing top-level OpenAPI field `{key}`.")

    paths = spec.get("paths", {})
    required_paths = [
        "/health",
        "/api/v1/auth/login",
        "/api/v1/transfers",
        "/api/v1/integrations/webhooks/payment",
        "/api/v1/ai/assist",
        "/api/v1/mcp/call",
    ]
    for rp in required_paths:
        if rp not in paths:
            errors.append(f"Missing required endpoint contract `{rp}`.")

    for path_key, methods in paths.items():
        for method, op in methods.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete"}:
                continue
            responses = op.get("responses", {})
            if not responses:
                errors.append(f"{method.upper()} {path_key}: missing responses.")

    return errors


def validate_json_artifacts(docs_dir: Path) -> list[str]:
    errors: list[str] = []
    mcp_path = docs_dir / "mcp-tools.schema.json"
    if not mcp_path.is_file():
        errors.append("Missing mcp-tools.schema.json")
    else:
        mcp = json.loads(mcp_path.read_text(encoding="utf-8"))
        tools = mcp.get("tools", [])
        if len(tools) < 5:
            errors.append(f"Expected >= 5 MCP tools documented, got {len(tools)}.")
        for tool in tools:
            for field in ("name", "readOnly", "requiresHumanConfirmation", "allowedRoles", "inputSchema", "outputSchema"):
                if field not in tool:
                    errors.append(f"MCP tool `{tool.get('name')}` missing `{field}`.")

    postman_path = docs_dir / "fincore.postman_collection.json"
    if not postman_path.is_file():
        errors.append("Missing fincore.postman_collection.json")
    else:
        pm = json.loads(postman_path.read_text(encoding="utf-8"))
        if not pm.get("item"):
            errors.append("Postman collection has no items.")

    return errors


def main() -> int:
    errors = validate_openapi_spec(API_DOCS_DIR / "openapi.yaml")
    errors.extend(validate_json_artifacts(API_DOCS_DIR))
    if errors:
        print("CONTRACT VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        return 1
    print("OpenAPI 3.1, MCP tool schemas, and Postman collection validated cleanly (0 errors).")
    return 0


if __name__ == "__main__":
    sys.exit(main())

