import { createHash } from "node:crypto";

export const EMBEDDING_DIM = 64;

export interface EmbeddingProvider {
  version: string;
  dimension: number;
  embed(text: string): Promise<number[]>;
}

/**
 * Deterministic local embedding provider (hashed bag-of-tokens -> L2-normalized 64-dim vector).
 * Enables reproducible cosine-similarity tests in pgvector with zero paid API keys.
 */
export class DeterministicMockEmbeddingProvider implements EmbeddingProvider {
  public readonly version = "mock-bow-64-v1";
  public readonly dimension = EMBEDDING_DIM;

  async embed(text: string): Promise<number[]> {
    const vec = new Array<number>(this.dimension).fill(0);
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    if (tokens.length === 0) {
      vec[0] = 1;
      return vec;
    }

    for (const token of tokens) {
      const digest = createHash("sha256").update(token).digest();
      const bucketA = digest[0] % this.dimension;
      const bucketB = digest[1] % this.dimension;
      const signA = digest[2] % 2 === 0 ? 1 : -1;
      const signB = digest[3] % 2 === 0 ? 1 : -1;
      vec[bucketA] += signA * 1.0;
      vec[bucketB] += signB * 0.5;
    }

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    if (norm === 0) {
      vec[0] = 1;
      return vec;
    }
    return vec.map((v) => Number((v / norm).toFixed(6)));
  }
}

export function formatVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

