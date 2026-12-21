import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../lib/api-client";
import { fetchInitialDashboardData } from "../lib/data-service";

describe("Phase 3 — Web API Client & Live Data Service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("unwraps { data } envelope and attaches X-Correlation-Id header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ id: "wal_1" }], meta: { correlationId: "c1" } }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<Array<{ id: string }>>("/api/v1/wallets", {
      baseUrl: "https://api.fincore.example",
    });

    expect(result).toEqual([{ id: "wal_1" }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.fincore.example/api/v1/wallets");
    expect((init.headers as Headers).get("X-Correlation-Id")).toBeTruthy();
  });

  it("maps API error envelopes to safe AppError instances", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "INSUFFICIENT_FUNDS",
              message: "Insufficient available simulated balance.",
            },
          }),
          { status: 422, headers: { "content-type": "application/json" } }
        )
      )
    );

    await expect(
      apiRequest("/api/v1/transfers", { method: "POST", body: { amountCents: 999999 } })
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
      userMessage: "Insufficient available simulated balance.",
    });
  });

  it("hydrates DashboardBundle from live API endpoints when forceLiveApi is true", async () => {
    const responses: Record<string, unknown> = {
      "/api/v1/wallets": [
        {
          id: "wal_usd_01",
          name: "Operating Wallet",
          currency: "USD",
          accountMask: "•••• 4821",
          balanceCents: 500000,
          availableCents: 500000,
          heldCents: 0,
          status: "active",
          isSimulated: true,
          updatedAt: "2026-12-21T00:00:00.000Z",
        },
      ],
      "/api/v1/beneficiaries": [
        {
          id: "ben_01",
          name: "Maya Patel",
          institution: "Horizon Mock",
          accountMask: "•••• 9012",
          currency: "USD",
          verified: true,
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      "/api/v1/transfers": [
        {
          id: "trf_01",
          reference: "FC-2026-0001",
          sourceWalletId: "wal_usd_01",
          beneficiaryId: "ben_01",
          amountCents: 25000,
          currency: "USD",
          description: "Test transfer",
          status: "completed",
          createdAt: "2026-12-20T00:00:00.000Z",
        },
      ],
      "/api/v1/disputes": [],
      "/api/v1/statements": [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        const key = Object.keys(responses).find((k) => url.endsWith(k)) ?? "";
        return new Response(JSON.stringify({ data: responses[key] ?? [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      })
    );

    const bundle = await fetchInitialDashboardData({ forceLiveApi: true });
    expect(bundle.wallets).toHaveLength(1);
    expect(bundle.beneficiaries[0].name).toBe("Maya Patel");
    expect(bundle.transactions[0].counterpartyName).toBe("Maya Patel");
    expect(bundle.transactions[0].amountCents).toBe(25000);
  });
});
