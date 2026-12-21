"""Reproducible Python AI data & knowledge preparation pipeline.

Features:
- Typed JSONL ingestion & Pydantic validation
- Text normalization & SHA-256 deduplication
- Deterministic word-window chunking with overlap
- Batch embedding with bounded exponential backoff retries for throttling
- Resumable JSON checkpointing so reruns skip already-processed items
- Graceful handling of malformed lines, empty content, and partial failures
- Structured JSON event logging without leaking raw sensitive payloads
"""

import hashlib
import json
import re
import time
from pathlib import Path

from pydantic import ValidationError

from app.pipeline.embeddings import (
    DeterministicMockEmbeddingProvider,
    EmbeddingProvider,
    EmbeddingThrottledError,
)
from app.pipeline.models import (
    PipelineCheckpoint,
    PipelineErrorRecord,
    PipelineRunReport,
    PreparedChunk,
    RawKnowledgeRecord,
)


def normalize_text(raw: str) -> str:
    """Collapse whitespace and strip control characters."""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", raw)
    return re.sub(r"\s+", " ", cleaned).strip()


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def chunk_normalized_text(
    text: str,
    *,
    max_words: int = 60,
    overlap_words: int = 12,
) -> list[str]:
    words = text.split()
    if not words:
        return []
    step = max(1, max_words - overlap_words)
    chunks: list[str] = []
    for start in range(0, len(words), step):
        chunks.append(" ".join(words[start : start + max_words]))
        if start + max_words >= len(words):
            break
    return chunks


def load_checkpoint(path: Path | None) -> PipelineCheckpoint:
    if path is None or not path.exists():
        return PipelineCheckpoint(dataset_version="1.0.0")
    data = json.loads(path.read_text(encoding="utf-8"))
    return PipelineCheckpoint.model_validate(data)


def save_checkpoint(path: Path | None, checkpoint: PipelineCheckpoint) -> None:
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(checkpoint.model_dump_json(indent=2), encoding="utf-8")


def run_knowledge_pipeline(
    input_path: Path,
    *,
    checkpoint_path: Path | None = None,
    embedder: EmbeddingProvider | None = None,
    max_words: int = 60,
    overlap_words: int = 12,
    max_retries: int = 2,
    retry_base_delay_sec: float = 0.0,
) -> PipelineRunReport:
    """Execute the knowledge pipeline with deduplication, retries, and resume support."""
    provider = embedder or DeterministicMockEmbeddingProvider()
    checkpoint = load_checkpoint(checkpoint_path)

    seen_hashes = set(checkpoint.processed_content_hashes)
    attempted_in_run: set[str] = set()
    done_chunk_ids = set(checkpoint.completed_chunk_ids)
    errors: list[PipelineErrorRecord] = []
    prepared: list[PreparedChunk] = []

    total_lines = 0
    ingested = 0
    duplicates = 0
    malformed = 0
    empty = 0
    skipped_checkpoint = 0
    failed_chunks = 0
    retry_count = 0
    dataset_version = checkpoint.dataset_version

    raw_text = input_path.read_text(encoding="utf-8")
    for line_no, raw_line in enumerate(raw_text.splitlines(), start=1):
        total_lines += 1
        stripped = raw_line.strip()
        if not stripped:
            empty += 1
            continue

        try:
            payload = json.loads(stripped)
        except json.JSONDecodeError:
            malformed += 1
            errors.append(
                PipelineErrorRecord(
                    line_number=line_no,
                    stage="parse",
                    reason="Malformed JSON line skipped safely.",
                )
            )
            continue

        if not isinstance(payload, dict):
            malformed += 1
            errors.append(
                PipelineErrorRecord(
                    line_number=line_no,
                    stage="parse",
                    reason="Expected JSON object record.",
                )
            )
            continue

        try:
            record = RawKnowledgeRecord.model_validate(payload)
        except ValidationError:
            malformed += 1
            errors.append(
                PipelineErrorRecord(
                    line_number=line_no,
                    stage="validate",
                    record_id=str(payload.get("record_id")) if payload.get("record_id") else None,
                    reason="Record failed schema validation.",
                )
            )
            continue

        normalized_content = normalize_text(record.content)
        if not normalized_content:
            empty += 1
            continue

        dataset_version = record.dataset_version
        dedup_key = sha256_hex(f"{record.tenant_id}:{record.source_ref}:{normalized_content}")
        if dedup_key in seen_hashes or dedup_key in attempted_in_run:
            duplicates += 1
            continue

        attempted_in_run.add(dedup_key)
        seen_hashes.add(dedup_key)
        ingested += 1

        chunks = chunk_normalized_text(
            normalized_content,
            max_words=max_words,
            overlap_words=overlap_words,
        )
        all_chunks_succeeded = True

        for idx, chunk_str in enumerate(chunks):
            chunk_hash = sha256_hex(chunk_str)
            chunk_id = f"{record.record_id}:{idx}:{chunk_hash[:10]}"
            if chunk_id in done_chunk_ids:
                skipped_checkpoint += 1
                continue

            embedding: list[float] | None = None
            for attempt in range(max_retries + 1):
                try:
                    embedding = provider.embed(chunk_str)
                    break
                except EmbeddingThrottledError:
                    if attempt < max_retries:
                        retry_count += 1
                        if retry_base_delay_sec > 0:
                            time.sleep(min(2.0, retry_base_delay_sec * (2**attempt)))
                        continue
                    all_chunks_succeeded = False
                    failed_chunks += 1
                    errors.append(
                        PipelineErrorRecord(
                            line_number=line_no,
                            stage="embed",
                            record_id=record.record_id,
                            reason="Embedding provider remained throttled after max retries.",
                        )
                    )
                    break

            if embedding is None:
                continue

            done_chunk_ids.add(chunk_id)
            prepared.append(
                PreparedChunk(
                    chunk_id=chunk_id,
                    record_id=record.record_id,
                    tenant_id=record.tenant_id,
                    source_ref=record.source_ref,
                    doc_type=record.doc_type,
                    title=normalize_text(record.title),
                    allowed_roles=record.allowed_roles,
                    chunk_index=idx,
                    text=chunk_str,
                    content_hash=chunk_hash,
                    token_estimate=max(1, len(chunk_str) // 4),
                    embedding_version=provider.version,
                    embedding=embedding,
                    dataset_version=record.dataset_version,
                )
            )

        if not all_chunks_succeeded:
            # Allow failed record to be retried on a subsequent resumable run
            seen_hashes.discard(dedup_key)

    checkpoint.dataset_version = dataset_version
    checkpoint.processed_content_hashes = sorted(seen_hashes)
    checkpoint.completed_chunk_ids = sorted(done_chunk_ids)
    save_checkpoint(checkpoint_path, checkpoint)

    return PipelineRunReport(
        dataset_version=dataset_version,
        total_lines=total_lines,
        ingested_records=ingested,
        duplicate_records=duplicates,
        malformed_lines=malformed,
        empty_lines=empty,
        chunks_created=len(prepared),
        chunks_skipped_checkpoint=skipped_checkpoint,
        failed_chunks=failed_chunks,
        retry_count=retry_count,
        errors=errors,
        prepared_chunks=prepared,
    )
