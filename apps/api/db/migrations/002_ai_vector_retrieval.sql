-- =============================================================================
-- Migration 002: AI-Ready Data Model, pgvector Embeddings & Tenant/Role Retrieval
-- =============================================================================
-- Stores tenant- and role-scoped document metadata and vector chunks with
-- embedding versioning, source provenance, revocation, soft delete, and retention.
-- Embedding dimension: 64 (deterministic local mock provider & test suite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS ai_documents (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL,
  source_ref         TEXT NOT NULL,
  title              TEXT NOT NULL,
  content            TEXT NOT NULL,
  content_hash       TEXT NOT NULL,
  doc_type           TEXT NOT NULL CHECK (doc_type IN ('policy', 'transaction_note', 'dispute_guide', 'ops_runbook', 'statement_note')),
  access_scope       TEXT NOT NULL CHECK (access_scope IN ('private', 'tenant', 'role_restricted', 'public_internal')),
  allowed_roles      TEXT[] NOT NULL CHECK (array_length(allowed_roles, 1) >= 1),
  embedding_version  TEXT NOT NULL,
  doc_version        INTEGER NOT NULL DEFAULT 1 CHECK (doc_version >= 1),
  is_revoked         BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at         TIMESTAMPTZ,
  retention_until    TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ai_documents_tenant_source UNIQUE (tenant_id, source_ref)
);

CREATE INDEX IF NOT EXISTS idx_ai_documents_tenant_active
  ON ai_documents (tenant_id, is_revoked, deleted_at);
CREATE INDEX IF NOT EXISTS idx_ai_documents_allowed_roles
  ON ai_documents USING GIN (allowed_roles);

CREATE TABLE IF NOT EXISTS ai_document_chunks (
  id                 TEXT PRIMARY KEY,
  document_id        TEXT NOT NULL REFERENCES ai_documents(id) ON DELETE CASCADE,
  tenant_id          TEXT NOT NULL,
  chunk_index        INTEGER NOT NULL CHECK (chunk_index >= 0),
  content            TEXT NOT NULL,
  content_hash       TEXT NOT NULL,
  token_estimate     INTEGER NOT NULL CHECK (token_estimate >= 0),
  embedding          vector(64) NOT NULL,
  embedding_version  TEXT NOT NULL,
  source_ref         TEXT NOT NULL,
  access_scope       TEXT NOT NULL CHECK (access_scope IN ('private', 'tenant', 'role_restricted', 'public_internal')),
  allowed_roles      TEXT[] NOT NULL CHECK (array_length(allowed_roles, 1) >= 1),
  is_revoked         BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at         TIMESTAMPTZ,
  retention_until    TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ai_chunks_doc_index UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_ai_chunks_tenant_active
  ON ai_document_chunks (tenant_id, is_revoked, deleted_at);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_source_ref
  ON ai_document_chunks (tenant_id, source_ref);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_allowed_roles
  ON ai_document_chunks USING GIN (allowed_roles);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_embedding_hnsw
  ON ai_document_chunks USING hnsw (embedding vector_cosine_ops);

