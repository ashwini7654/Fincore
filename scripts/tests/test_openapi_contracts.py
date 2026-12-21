"""Unit tests for OpenAPI 3.1 & MCP contract validation."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from validate_openapi import API_DOCS_DIR, validate_json_artifacts, validate_openapi_spec  # noqa: E402


class TestApiContracts(unittest.TestCase):
    def test_real_openapi_and_mcp_contracts_are_valid(self) -> None:
        self.assertEqual(validate_openapi_spec(API_DOCS_DIR / "openapi.yaml"), [])
        self.assertEqual(validate_json_artifacts(API_DOCS_DIR), [])

    def test_detects_missing_required_paths_and_wrong_openapi_version(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "openapi.yaml"
            bad.write_text("openapi: 2.0\ninfo:\n  title: Bad\npaths: {}\ncomponents: {}\n", encoding="utf-8")
            errors = validate_openapi_spec(bad)
            self.assertTrue(any("3.1" in e for e in errors))
            self.assertTrue(any("/api/v1/transfers" in e for e in errors))


if __name__ == "__main__":
    unittest.main()

