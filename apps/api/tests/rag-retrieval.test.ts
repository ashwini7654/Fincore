import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";
import { chunkText } from "../src/rag/chunker.js";
import { RagService } from "../src/rag/rag.service.js";

const pool = createPool();
const rag = new RagService(pool);

const TENANT_A = `tenant_rag_a_${randomUUID().slice(0, 6)}`;
const TENANT_B = `tenant_rag_b_${randomUUID().slice(0, 6)}`;

describe("AI-ready pgvector RAG retrieval (tenant/role isolation & lifecycle)", () => {
  beforeAll(async () => {
    await runMigrations(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("chunks text deterministically with overlap", () => {
    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ");
    const chunks = chunkText(words, { maxWords: 50, overlapWords: 10 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0].contentHash).toBe(chunkText(words, { maxWords: 50, overlapWords: 10 })[0].contentHash);
  });

  it("ingests, retrieves via pgvector cosine similarity, and re-indexes on content change", async () => {
    const ref = `policy://dispute-${randomUUID().slice(0, 6)}`;

    const first = await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: ref,
      title: "Dispute Guide v1",
      content: "Customers may file a duplicate charge dispute within sixty days for simulated transfers.",
      docType: "dispute_guide",
      accessScope: "tenant",
      allowedRoles: ["customer", "ops_analyst"],
    });
    expect(first.status).toBe("inserted");
    expect(first.docVersion).toBe(1);

    const same = await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: ref,
      title: "Dispute Guide v1",
      content: "Customers may file a duplicate charge dispute within sixty days for simulated transfers.",
      docType: "dispute_guide",
      accessScope: "tenant",
      allowedRoles: ["customer", "ops_analyst"],
    });
    expect(same.status).toBe("unchanged");

    const updated = await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: ref,
      title: "Dispute Guide v2",
      content: "Updated policy: Customers may file a duplicate charge dispute within ninety days with reversal support.",
      docType: "dispute_guide",
      accessScope: "tenant",
      allowedRoles: ["customer", "ops_analyst"],
    });
    expect(updated.status).toBe("reindexed");
    expect(updated.docVersion).toBe(2);

    const hits = await rag.retrieve({
      tenantId: TENANT_A,
      role: "customer",
      query: "duplicate charge dispute ninety days",
      topK: 5,
    });
    expect(hits.some((h) => h.sourceRef === ref && h.content.includes("ninety days"))).toBe(true);
    expect(hits.some((h) => h.content.includes("sixty days"))).toBe(false);
  });

  it("enforces strict tenant and role isolation on vector retrieval", async () => {
    const opsRef = `runbook://ops-secret-${randomUUID().slice(0, 6)}`;
    const otherTenantRef = `policy://beta-secret-${randomUUID().slice(0, 6)}`;

    await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: opsRef,
      title: "Ops Escalation Runbook",
      content: "Sensitive operations escalation steps for ACH clearing variance reconciliation.",
      docType: "ops_runbook",
      accessScope: "role_restricted",
      allowedRoles: ["ops_analyst", "finance_admin"],
    });

    await rag.ingestDocument({
      tenantId: TENANT_B,
      sourceRef: otherTenantRef,
      title: "Tenant B Confidential Policy",
      content: "Tenant B exclusive ACH clearing variance treasury threshold secret.",
      docType: "policy",
      accessScope: "tenant",
      allowedRoles: ["customer", "ops_analyst", "finance_admin"],
    });

    // Customer in Tenant A cannot retrieve ops-only doc OR Tenant B doc
    const customerHits = await rag.retrieve({
      tenantId: TENANT_A,
      role: "customer",
      query: "ACH clearing variance reconciliation treasury secret",
      topK: 10,
    });
    expect(customerHits.some((h) => h.sourceRef === opsRef)).toBe(false);
    expect(customerHits.some((h) => h.sourceRef === otherTenantRef)).toBe(false);

    // Ops analyst in Tenant A CAN retrieve ops doc, still CANNOT retrieve Tenant B doc
    const opsHits = await rag.retrieve({
      tenantId: TENANT_A,
      role: "ops_analyst",
      query: "ACH clearing variance reconciliation treasury secret",
      topK: 10,
    });
    expect(opsHits.some((h) => h.sourceRef === opsRef)).toBe(true);
    expect(opsHits.some((h) => h.sourceRef === otherTenantRef)).toBe(false);
  });

  it("excludes revoked, soft-deleted, and expired-retention content from retrieval", async () => {
    const revokeRef = `policy://revoke-${randomUUID().slice(0, 6)}`;
    const deleteRef = `policy://delete-${randomUUID().slice(0, 6)}`;
    const expiredRef = `policy://expired-${randomUUID().slice(0, 6)}`;

    await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: revokeRef,
      title: "Revokable Policy",
      content: "Unique marker zeta_revoke_check fee schedule rules.",
      docType: "policy",
      accessScope: "tenant",
      allowedRoles: ["customer"],
    });
    await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: deleteRef,
      title: "Deletable Policy",
      content: "Unique marker zeta_delete_check settlement notice.",
      docType: "policy",
      accessScope: "tenant",
      allowedRoles: ["customer"],
    });
    await rag.ingestDocument({
      tenantId: TENANT_A,
      sourceRef: expiredRef,
      title: "Expired Retention Policy",
      content: "Unique marker zeta_expired_check archive note.",
      docType: "policy",
      accessScope: "tenant",
      allowedRoles: ["customer"],
      retentionUntil: "2020-01-01T00:00:00.000Z",
    });

    await rag.revokeDocument(TENANT_A, revokeRef);
    await rag.softDeleteDocument(TENANT_A, deleteRef);

    const hits = await rag.retrieve({
      tenantId: TENANT_A,
      role: "customer",
      query: "zeta_revoke_check zeta_delete_check zeta_expired_check",
      topK: 10,
    });
    expect(hits.some((h) => h.sourceRef === revokeRef)).toBe(false);
    expect(hits.some((h) => h.sourceRef === deleteRef)).toBe(false);
    expect(hits.some((h) => h.sourceRef === expiredRef)).toBe(false);
  });

  it("rejects documents with empty allowedRoles (failure path)", async () => {
    await expect(
      rag.ingestDocument({
        tenantId: TENANT_A,
        sourceRef: `policy://invalid-${randomUUID().slice(0, 6)}`,
        title: "Invalid",
        content: "Should fail because no roles allowed.",
        docType: "policy",
        accessScope: "private",
        allowedRoles: [],
      })
    ).rejects.toThrow(/allowedRoles/i);
  });
});

