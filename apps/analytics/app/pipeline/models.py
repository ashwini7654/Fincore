"""Typed Pydantic models for the Python AI data & knowledge pipeline."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class RawKnowledgeRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")

    record_id: str = Field(min_length=1)
    tenant_id: str = Field(min_length=1)
    source_ref: str = Field(min_length=1)
    doc_type: Literal[
        "policy",
        "transaction_note",
        "dispute_guide",
        "ops_runbook",
        "statement_note",
    ]
    title: str = Field(min_length=1)
    content: str = Field(min_length=1)
    allowed_roles: list[str] = Field(min_length=1)
    dataset_version: str = Field(default="1.0.0")


class PreparedChunk(BaseModel):
    chunk_id: str
    record_id: str
    tenant_id: str
    source_ref: str
    doc_type: str
    title: str
    allowed_roles: list[str]
    chunk_index: int
    text: str
    content_hash: str
    token_estimate: int
    embedding_version: str
    embedding: list[float]
    dataset_version: str


class PipelineErrorRecord(BaseModel):
    line_number: int
    reason: str
    stage: Literal["parse", "validate", "embed"]
    record_id: str | None = None


class PipelineCheckpoint(BaseModel):
    dataset_version: str
    processed_content_hashes: list[str] = Field(default_factory=list)
    completed_chunk_ids: list[str] = Field(default_factory=list)


class PipelineRunReport(BaseModel):
    dataset_version: str
    total_lines: int
    ingested_records: int
    duplicate_records: int
    malformed_lines: int
    empty_lines: int
    chunks_created: int
    chunks_skipped_checkpoint: int
    failed_chunks: int
    retry_count: int
    errors: list[PipelineErrorRecord] = Field(default_factory=list)
    prepared_chunks: list[PreparedChunk] = Field(default_factory=list)

