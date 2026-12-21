import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { OperationsDashboard } from "@/components/operations/operations-dashboard";
import { renderWithProviders } from "./test-utils";

describe("OperationsDashboard authorization boundary", () => {
  it("blocks customer role and allows switching to ops_analyst", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OperationsDashboard />, {
      providerProps: { initialRole: "customer" },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      /operations access required/i
    );
    expect(screen.queryByText(/reconciliation overview/i)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: /switch simulated role to operations analyst/i,
      })
    );

    expect(
      await screen.findByRole("heading", { name: /risk alerts/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /dispute triage queue/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /reconciliation overview/i })
    ).toBeInTheDocument();
  });

  it("renders operations queues directly for finance_admin and updates alert status", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OperationsDashboard />, {
      providerProps: { initialRole: "finance_admin" },
    });

    expect(screen.getByText(/repeated timeout retry/i)).toBeInTheDocument();
    const select = screen.getByLabelText(/update status for rsk_301/i);
    await user.selectOptions(select, "escalated");
    expect(select).toHaveValue("escalated");
  });
});

