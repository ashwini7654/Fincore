"""Automated tests for the Python AI data & knowledge pipeline."""

from pathlib import Path

from app.pipeline.embeddings import (
    DeterministicMockEmbeddingProvider,
    EmbeddingThrottledError,
)
from app.pipeline.processor import run_knowledge_pipeline

DATASET_PATH = Path(__file__).resolve().parent.parent / "data" / "fincore_knowledge_v1.jsonl"


class FlakyThrottleEmbedder:
    """Fails with throttling on the first N calls, then delegates to deterministic mock."""

    version = "mock-flaky-v1"
    dimension = 64

    def __init__(self, fail_times: int) -> None:
        self.fail_times = fail_times
        self.calls = 0
        self._inner = DeterministicMockEmbeddingProvider()

    def embed(self, text: str) -> list[float]:
        self.calls += 1
        if self.calls <= self.fail_times:
            raise EmbeddingThrottledError("HTTP 429 simulated throttling")
        return self._inner.embed(text)


def test_pipeline_ingests_dedups_and_handles_malformed_and_empty_lines(tmp_path: Path) -> None:
    checkpoint = tmp_path / "checkpoint.json"
    report = run_knowledge_pipeline(DATASET_PATH, checkpoint_path=checkpoint)

    assert report.dataset_version == "1.0.0"
    assert report.ingested_records == 3  # kn_001, kn_002, kn_003
    assert report.duplicate_records == 1  # kn_002_dup
    assert report.malformed_lines == 1  # {not-valid-json
    assert report.empty_lines == 1  # kn_empty whitespace-only content
    assert report.failed_chunks == 0
    assert report.chunks_created == 3
    assert checkpoint.exists()

    # Every chunk carries provenance and normalized 64-dim vector
    for chunk in report.prepared_chunks:
        assert len(chunk.embedding) == 64
        assert chunk.embedding_version == "mock-bow-64-v1"
        assert chunk.source_ref


def test_pipeline_is_idempotent_and_resumable_via_checkpoint(tmp_path: Path) -> None:
    checkpoint = tmp_path / "resume_cp.json"

    first = run_knowledge_pipeline(DATASET_PATH, checkpoint_path=checkpoint)
    assert first.ingested_records == 3
    assert first.chunks_created == 3

    second = run_knowledge_pipeline(DATASET_PATH, checkpoint_path=checkpoint)
    assert second.ingested_records == 0
    assert second.chunks_created == 0
    assert second.duplicate_records == 4  # all valid records already seen in checkpoint


def test_pipeline_retries_on_throttling_and_recovers(tmp_path: Path) -> None:
    flaky = FlakyThrottleEmbedder(fail_times=2)
    report = run_knowledge_pipeline(
        DATASET_PATH,
        checkpoint_path=tmp_path / "cp_retry.json",
        embedder=flaky,
        max_retries=2,
    )
    assert report.retry_count == 2
    assert report.failed_chunks == 0
    assert report.chunks_created == 3


def test_pipeline_records_partial_failure_when_throttling_persists(tmp_path: Path) -> None:
    always_throttled = FlakyThrottleEmbedder(fail_times=50)
    checkpoint = tmp_path / "cp_partial.json"

    report = run_knowledge_pipeline(
        DATASET_PATH,
        checkpoint_path=checkpoint,
        embedder=always_throttled,
        max_retries=1,
    )
    assert report.failed_chunks == 3
    assert report.chunks_created == 0
    assert all(e.stage == "embed" for e in report.errors if e.record_id)
    assert report.retry_count == 3

    # Because failed records are NOT committed to seen_hashes, re-running with a healthy
    # provider cleanly recovers them!
    recovered = run_knowledge_pipeline(
        DATASET_PATH,
        checkpoint_path=checkpoint,
        embedder=DeterministicMockEmbeddingProvider(),
    )
    assert recovered.failed_chunks == 0
    assert recovered.chunks_created == 3

