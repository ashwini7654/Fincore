import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import CustomerOverviewPage from "@/app/page";
import { TransactionTable } from "@/components/customer/transaction-table";
import { INITIAL_TRANSACTIONS } from "@/lib/fixtures";
import { escapeCsvCell } from "@/lib/format";
import { toSafeErrorMessage } from "@/lib/errors";
import { renderWithProviders } from "./test-utils";

describe("Customer dashboard & transaction states", () => {
  it("renders simulated balance labels and loads wallet cards (main success path)", async () => {
    renderWithProviders(<CustomerOverviewPage />);

    expect(
      await screen.findByRole("heading", { name: /customer dashboard/i })
    ).toBeInTheDocument();
    expect(screen.getAllByText(/simulated balance/i).length).toBeGreaterThanOrEqual(
      3
    );
    expect(screen.getByText(/primary operating wallet/i)).toBeInTheDocument();
    expect(screen.getByText(/european travel wallet/i)).toBeInTheDocument();
  });

  it("displays all four transaction lifecycle states and supports filtering", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TransactionTable transactions={INITIAL_TRANSACTIONS} />);

    expect(screen.getAllByText("Completed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Reversed").length).toBeGreaterThan(0);

    await user.selectOptions(screen.getByLabelText(/status/i), "failed");
    expect(screen.getByText("FC-2026-1003")).toBeInTheDocument();
    expect(screen.queryByText("FC-2026-1001")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/search transactions/i), "nonexistent");
    expect(screen.getByText(/no matching transactions/i)).toBeInTheDocument();
  });

  it("triggers a safe error state with retry and never exposes secrets or stack traces", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CustomerOverviewPage />);

    const errorBtn = await screen.findByRole("button", {
      name: /test error state/i,
    });
    await user.click(errorBtn);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /unable to load synthetic fincore records/i
    );

    const sanitized = toSafeErrorMessage(
      new Error("Bearer sk-secret1234567890 at fetch (app.ts:12:4)")
    );
    expect(sanitized).not.toMatch(/sk-secret/i);
    expect(sanitized).not.toMatch(/app\.ts/i);

    expect(escapeCsvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
  });
});

