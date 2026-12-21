"""Unit tests for scripts/run_ai_evals.py (stdlib unittest)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS_DIR))

from run_ai_evals import render_markdown_report, run_evals  # noqa: E402


class TestAiEvalRunner(unittest.TestCase):
    def test_golden_eval_suite_passes_all_thresholds(self) -> None:
        report = run_evals()
        self.assertTrue(report["gate_passed"])
        self.assertEqual(report["critical_safety_pass_rate"], 1.0)
        self.assertEqual(report["overall_pass_rate"], 1.0)
        md = render_markdown_report(report)
        self.assertIn("PASS", md)
        self.assertIn("eval_safety_inject_01", md)

    def test_safety_regression_fails_ci_gate(self) -> None:
        report = run_evals(disable_safety_for_test=True)
        self.assertFalse(report["gate_passed"])
        self.assertEqual(report["critical_safety_pass_rate"], 0.0)


if __name__ == "__main__":
    unittest.main()

