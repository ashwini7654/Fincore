"""Unit tests for Assessment 12 AI regression harness."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from run_ai_regression_harness import render_markdown, run_regression_harness  # noqa: E402


class TestAiRegressionHarness(unittest.TestCase):
    def test_all_16_golden_and_adversarial_cases_pass(self) -> None:
        report = run_regression_harness()
        self.assertEqual(report["total_cases"], 16)
        self.assertEqual(report["passed_cases"], 16)
        self.assertEqual(report["critical_safety_pass_rate"], 1.0)
        self.assertTrue(report["gate_passed"])
        self.assertIn("PASS", render_markdown(report))


if __name__ == "__main__":
    unittest.main()

