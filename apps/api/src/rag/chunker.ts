import { createHash } from "node:crypto";

export interface TextChunk {
  chunkIndex: number;
  content: string;
  contentHash: string;
  tokenEstimate: number;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Deterministic word-window chunker with configurable overlap.
 * Guarantees reproducible chunk boundaries and SHA-256 provenance hashes.
 */
export function chunkText(
  content: string,
  options?: { maxWords?: number; overlapWords?: number }
): TextChunk[] {
  const maxWords = Math.max(10, options?.maxWords ?? 80);
  const overlapWords = Math.min(
    Math.floor(maxWords / 2),
    Math.max(0, options?.overlapWords ?? 15)
  );

  const normalized = content.replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  const words = normalized.split(" ");
  const chunks: TextChunk[] = [];
  const step = Math.max(1, maxWords - overlapWords);

  let idx = 0;
  for (let start = 0; start < words.length; start += step) {
    const slice = words.slice(start, start + maxWords).join(" ");
    chunks.push({
      chunkIndex: idx,
      content: slice,
      contentHash: sha256(slice),
      tokenEstimate: Math.ceil(slice.length / 4),
    });
    idx += 1;
    if (start + maxWords >= words.length) break;
  }

  return chunks;
}

