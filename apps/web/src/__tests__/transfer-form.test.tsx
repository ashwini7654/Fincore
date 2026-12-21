import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TransferForm } from "@/components/customer/transfer-form";
import { renderWithProviders } from "./test-utils";

describe("TransferForm", () => {
  it("submits a valid simulated transfer (main success path)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TransferForm />);

    await user.type(screen.getByLabelText(/amount/i), "125.50");
    await user.type(
      screen.getByLabelText(/memo \/ reference note/i),
      "Synthetic invoice payment"
    );
    await user.click(
      screen.getByRole("button", { name: /send simulated transfer/i })
    );

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/simulated transfer submitted/i);
    expect(status).toHaveTextContent(/pending/i);
  });

  it("rejects invalid amount and short memo via client-side Zod validation", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TransferForm />);

    await user.type(screen.getByLabelText(/amount/i), "-50");
    await user.type(screen.getByLabelText(/memo \/ reference note/i), "hi");
    await user.click(
      screen.getByRole("button", { name: /send simulated transfer/i })
    );

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(/valid positive amount/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/at least 3 characters/i)
    ).toBeInTheDocument();
  });

  it("enforces available simulated balance boundary", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TransferForm />);

    await user.type(screen.getByLabelText(/amount/i), "20000");
    await user.type(
      screen.getByLabelText(/memo \/ reference note/i),
      "Over balance check"
    );
    await user.click(
      screen.getByRole("button", { name: /send simulated transfer/i })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /insufficient available simulated balance/i
    );
  });

  it("handles simulated provider failure cleanly (failure path)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TransferForm />);

    await user.type(screen.getByLabelText(/amount/i), "50");
    await user.type(
      screen.getByLabelText(/memo \/ reference note/i),
      "Failure path check"
    );
    await user.click(screen.getByLabelText(/simulate provider failure/i));
    await user.click(
      screen.getByRole("button", { name: /send simulated transfer/i })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /no balance was debited/i
    );
  });
});

