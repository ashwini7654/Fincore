"""Deterministic local embedding provider with optional retry/throttling errors."""

import hashlib
import math
import re
from typing import Protocol


class EmbeddingThrottledError(RuntimeError):
    """Raised when an embedding provider throttles requests (HTTP 429 style)."""


class EmbeddingProvider(Protocol):
    version: str
    dimension: int

    def embed(self, text: str) -> list[float]: ...


class DeterministicMockEmbeddingProvider:
    """Produces reproducible L2-normalized vectors without external API keys."""

    version: str = "mock-bow-64-v1"
    dimension: int = 64

    def embed(self, text: str) -> list[float]:
        vec = [0.0] * self.dimension
        tokens = [
            tok
            for tok in re.sub(r"[^a-z0-9\s]+", " ", text.lower()).split()
            if len(tok) >= 2
        ]
        if not tokens:
            vec[0] = 1.0
            return vec

        for token in tokens:
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            idx_a = digest[0] % self.dimension
            idx_b = digest[1] % self.dimension
            sign_a = 1.0 if digest[2] % 2 == 0 else -1.0
            sign_b = 1.0 if digest[3] % 2 == 0 else -1.0
            vec[idx_a] += sign_a * 1.0
            vec[idx_b] += sign_b * 0.5

        norm = math.sqrt(sum(v * v for v in vec))
        if norm == 0.0:
            vec[0] = 1.0
            return vec
        return [round(v / norm, 6) for v in vec]

