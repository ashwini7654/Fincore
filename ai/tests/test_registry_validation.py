"""Unit tests for ai/validate_registry.py (stdlib unittest)."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(AI_ROOT))

from validate_registry import validate_registry  # noqa: E402


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


class TestRegistryValidation(unittest.TestCase):
    def test_real_registry_is_valid(self) -> None:
        errors = validate_registry(AI_ROOT)
        self.assertEqual(errors, [])

    def test_rejects_duplicate_versions_and_bad_semver(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(root / "schemas" / "out.json", {"type": "object"})
            base = {
                "id": "demo.prompt",
                "version": "1.0.0",
                "owner": "team",
                "purpose": "test",
                "allowed_tools": ["tool_a"],
                "output_schema_ref": "schemas/out.json",
                "status": "active",
                "max_tokens": 100,
                "system_instruction": "Be safe.",
                "changelog": ["init"],
            }
            _write_json(root / "prompts" / "a.json", base)
            _write_json(root / "prompts" / "b.json", base)
            _write_json(root / "prompts" / "c.json", {**base, "id": "bad.ver", "version": "v1"})
            (root / "agents").mkdir(parents=True, exist_ok=True)

            errors = validate_registry(root)
            self.assertTrue(any("duplicate prompt" in e for e in errors))
            self.assertTrue(any("not valid semver" in e for e in errors))

    def test_rejects_missing_fields_secret_pattern_and_broken_schema_ref(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(
                root / "prompts" / "bad.json",
                {
                    "id": "demo.secret",
                    "version": "1.0.0",
                    "status": "active",
                    "output_schema_ref": "schemas/missing.json",
                    "system_instruction": "Use sk-1234567890abcdefghij",
                },
            )
            (root / "agents").mkdir(parents=True, exist_ok=True)

            errors = validate_registry(root)
            self.assertTrue(any("missing required field `owner`" in e for e in errors))
            self.assertTrue(any("secret pattern" in e for e in errors))
            self.assertTrue(any("missing output_schema_ref" in e for e in errors))


if __name__ == "__main__":
    unittest.main()

