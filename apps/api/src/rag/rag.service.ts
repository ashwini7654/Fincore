import { randomUUID } from "node:crypto";
import type pg from "pg";
import { chunkText, sha256 } from "./chunker.js";
import {
  DeterministicMockEmbeddingProvider,
  formatVectorLiteral,
  type EmbeddingProvider,
} from "./embeddings.js";

export type DocType =
  | "policy"
  | "transaction_note"
  | "dispute_guide"
  | "ops_runbook"
  | "statement_note";

export type AccessScope =
  | "private"
  | "tenant"
  | "role_restricted"
  | "public_internal";

export interface IngestDocumentInput {
  tenantId: string;
  sourceRef: string;
  title: string;
  content: string;
  docType: DocType;
  accessScope: AccessScope;
  allowedRoles: string[];
  retentionUntil?: string | null;
}

export interface IngestResult {
  documentId: string;
  docVersion: number;
  chunkCount: number;
  status: "inserted" | "reindexed" | "unchanged";
  embeddingVersion: string;
}

export interface RetrievalQuery {
  tenantId: string;
  role: string;
  query: string;
  topK?: number;
  docTypes?: DocType[];
  embeddingVersion?: string;
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  sourceRef: string;
  docType: DocType;
  title: string;
  content: string;
  embeddingVersion: string;
  similarity: number;
  accessScope: AccessScope;
}

export class RagService {
  constructor(
    private readonly pool: pg.Pool,
    private readonly embedder: EmbeddingProvider = new DeterministicMockEmbeddingProvider()
  ) {}

  /**
   * Ingests a document into `ai_documents` + `ai_document_chunks`.
   * If `(tenant_id, source_ref)` already exists with identical content & embedding version,
   * skips work (`unchanged`). If content changed, atomically re-indexes chunks and bumps `doc_version`.
   */
  async ingestDocument(input: IngestDocumentInput): Promise<IngestResult> {
    if (input.allowedRoles.length === 0) {
      throw new Error("allowedRoles must contain at least one role.");
    }

    const contentHash = sha256(input.content.trim());
    const client = await this.pool.connect();

    try {
      await client.query("BEGIN");

      const existing = await client.query<{
        id: string;
        content_hash: string;
        embedding_version: string;
        doc_version: number;
      }>(
        `SELECT id, content_hash, embedding_version, doc_version
         FROM ai_documents
         WHERE tenant_id = $1 AND source_ref = $2
         FOR UPDATE`,
        [input.tenantId, input.sourceRef]
      );

      if (
        existing.rowCount &&
        existing.rows[0].content_hash === contentHash &&
        existing.rows[0].embedding_version === this.embedder.version
      ) {
        const countRes = await client.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM ai_document_chunks WHERE document_id = $1",
          [existing.rows[0].id]
        );
        await client.query("COMMIT");
        return {
          documentId: existing.rows[0].id,
          docVersion: existing.rows[0].doc_version,
          chunkCount: Number(countRes.rows[0].cnt),
          status: "unchanged",
          embeddingVersion: this.embedder.version,
        };
      }

      const isReindex = Boolean(existing.rowCount && existing.rowCount > 0);
      const docId = isReindex
        ? existing.rows[0].id
        : `doc_${randomUUID().slice(0, 12)}`;
      const nextVersion = isReindex ? existing.rows[0].doc_version + 1 : 1;

      if (isReindex) {
        await client.query(
          `UPDATE ai_documents
           SET title = $2,
               content = $3,
               content_hash = $4,
               doc_type = $5,
               access_scope = $6,
               allowed_roles = $7::text[],
               embedding_version = $8,
               doc_version = $9,
               is_revoked = FALSE,
               deleted_at = NULL,
               retention_until = $10,
               updated_at = NOW()
           WHERE id = $1`,
          [
            docId,
            input.title,
            input.content,
            contentHash,
            input.docType,
            input.accessScope,
            input.allowedRoles,
            this.embedder.version,
            nextVersion,
            input.retentionUntil ?? null,
          ]
        );
        await client.query(
          "DELETE FROM ai_document_chunks WHERE document_id = $1",
          [docId]
        );
      } else {
        await client.query(
          `INSERT INTO ai_documents
             (id, tenant_id, source_ref, title, content, content_hash, doc_type, access_scope, allowed_roles, embedding_version, doc_version, retention_until)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],$10,$11,$12)`,
          [
            docId,
            input.tenantId,
            input.sourceRef,
            input.title,
            input.content,
            contentHash,
            input.docType,
            input.accessScope,
            input.allowedRoles,
            this.embedder.version,
            nextVersion,
            input.retentionUntil ?? null,
          ]
        );
      }

      const chunks = chunkText(input.content);
      for (const chunk of chunks) {
        const embedding = await this.embedder.embed(chunk.content);
        await client.query(
          `INSERT INTO ai_document_chunks
             (id, document_id, tenant_id, chunk_index, content, content_hash, token_estimate, embedding, embedding_version, source_ref, access_scope, allowed_roles, retention_until)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::vector,$9,$10,$11,$12::text[],$13)`,
          [
            `chk_${randomUUID().slice(0, 12)}`,
            docId,
            input.tenantId,
            chunk.chunkIndex,
            chunk.content,
            chunk.contentHash,
            chunk.tokenEstimate,
            formatVectorLiteral(embedding),
            this.embedder.version,
            input.sourceRef,
            input.accessScope,
            input.allowedRoles,
            input.retentionUntil ?? null,
          ]
        );
      }

      await client.query("COMMIT");
      return {
        documentId: docId,
        docVersion: nextVersion,
        chunkCount: chunks.length,
        status: isReindex ? "reindexed" : "inserted",
        embeddingVersion: this.embedder.version,
      };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Revokes or soft-deletes a document and propagates the flag to its chunks
   * so excluded content can never surface in vector retrieval.
   */
  async revokeDocument(tenantId: string, sourceRef: string): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const docRes = await client.query<{ id: string }>(
        `UPDATE ai_documents
         SET is_revoked = TRUE, updated_at = NOW()
         WHERE tenant_id = $1 AND source_ref = $2
         RETURNING id`,
        [tenantId, sourceRef]
      );
      if (docRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `UPDATE ai_document_chunks SET is_revoked = TRUE WHERE document_id = $1`,
        [docRes.rows[0].id]
      );
      await client.query("COMMIT");
      return true;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async softDeleteDocument(tenantId: string, sourceRef: string): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const docRes = await client.query<{ id: string }>(
        `UPDATE ai_documents
         SET deleted_at = NOW(), updated_at = NOW()
         WHERE tenant_id = $1 AND source_ref = $2
         RETURNING id`,
        [tenantId, sourceRef]
      );
      if (docRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `UPDATE ai_document_chunks SET deleted_at = NOW() WHERE document_id = $1`,
        [docRes.rows[0].id]
      );
      await client.query("COMMIT");
      return true;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Tenant- and role-aware cosine similarity retrieval via pgvector (`<=>`).
   * Strictly excludes:
   * - Other tenants (`c.tenant_id = $2`)
   * - Unauthorized roles (`$3 = ANY(c.allowed_roles)`)
   * - Revoked (`is_revoked = TRUE`) and soft-deleted (`deleted_at IS NOT NULL`) content
   * - Expired retention windows (`retention_until IS NOT NULL AND retention_until <= NOW()`)
   */
  async retrieve(params: RetrievalQuery): Promise<RetrievedChunk[]> {
    const topK = Math.max(1, Math.min(20, params.topK ?? 5));
    const embedding = await this.embedder.embed(params.query);
    const vecLiteral = formatVectorLiteral(embedding);
    const version = params.embeddingVersion ?? this.embedder.version;

    const values: unknown[] = [vecLiteral, params.tenantId, params.role, version];
    let docTypeClause = "";
    if (params.docTypes && params.docTypes.length > 0) {
      values.push(params.docTypes);
      docTypeClause = `AND d.doc_type = ANY($${values.length}::text[])`;
    }
    values.push(topK);
    const limitParam = `$${values.length}`;

    const res = await this.pool.query<{
      chunk_id: string;
      document_id: string;
      source_ref: string;
      doc_type: DocType;
      title: string;
      content: string;
      embedding_version: string;
      access_scope: AccessScope;
      similarity: number;
    }>(
      `SELECT
         c.id AS chunk_id,
         c.document_id,
         c.source_ref,
         d.doc_type,
         d.title,
         c.content,
         c.embedding_version,
         c.access_scope,
         1 - (c.embedding <=> $1::vector) AS similarity
       FROM ai_document_chunks c
       INNER JOIN ai_documents d ON d.id = c.document_id
       WHERE c.tenant_id = $2
         AND d.tenant_id = $2
         AND $3 = ANY(c.allowed_roles)
         AND $3 = ANY(d.allowed_roles)
         AND c.embedding_version = $4
         AND c.is_revoked = FALSE
         AND d.is_revoked = FALSE
         AND c.deleted_at IS NULL
         AND d.deleted_at IS NULL
         AND (c.retention_until IS NULL OR c.retention_until > NOW())
         AND (d.retention_until IS NULL OR d.retention_until > NOW())
         ${docTypeClause}
       ORDER BY c.embedding <=> $1::vector ASC
       LIMIT ${limitParam}`,
      values
    );

    return res.rows.map((r) => ({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      sourceRef: r.source_ref,
      docType: r.doc_type,
      title: r.title,
      content: r.content,
      embeddingVersion: r.embedding_version,
      similarity: Number(r.similarity),
      accessScope: r.access_scope,
    }));
  }
}

