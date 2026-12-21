import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import CustomerOverviewPage from "@/app/page";
import { FinCoreAssistant } from "@/components/assistant/fincore-assistant";
import { useFinCore } from "@/lib/fincore-context";
import { renderWithProviders } from "./test-utils";

function AssistantLauncher({
  children,
}: {
  children?: React.ReactNode;
}) {
  const { setAssistantOpen } = useFinCore();
  return (
    <>
      <button type="button" onClick={() => setAssistantOpen(true)}>
        Open Assistant
      </button>
      {children}
      <FinCoreAssistant />
    </>
  );
}

describe("FinCoreAssistant AI extension", () => {
  it("streams grounded response with source references and records user correction", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AssistantLauncher />);

    await user.click(screen.getByRole("button", { name: /open assistant/i }));
    expect(
      screen.getByRole("dialog", { name: /fincore assistant/i })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /summarize my simulated balances/i })
    );

    expect(await screen.findByText(/source references/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/data used:/i)).toBeInTheDocument();
    expect(screen.getAllByText(/primary operating wallet/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /suggest correction/i }));
    await user.type(
      screen.getByLabelText(/provide a correction/i),
      "Include GBP yield details too."
    );
    await user.click(screen.getByRole("button", { name: /save correction/i }));

    expect(await screen.findByText(/feedback saved/i)).toBeInTheDocument();
    expect(
      screen.getByText(/include gbp yield details too/i)
    ).toBeInTheDocument();
  });

  it("enforces role boundaries inside assistant responses", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AssistantLauncher />, {
      providerProps: { initialRole: "customer" },
    });

    await user.click(screen.getByRole("button", { name: /open assistant/i }));
    await user.click(
      screen.getByRole("button", {
        name: /summarize open risk alerts and reconciliation/i,
      })
    );

    expect(
      await screen.findByText(
        /restricted to operations roles/i,
        {},
        { timeout: 5000 }
      )
    ).toBeInTheDocument();
  });

  it("supports cancelling an active stream", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AssistantLauncher />);

    await user.click(screen.getByRole("button", { name: /open assistant/i }));
    await user.click(
      screen.getByRole("button", { name: /summarize my simulated balances/i })
    );

    const stopBtn = await screen.findByRole("button", {
      name: /stop generating/i,
    });
    await user.click(stopBtn);

    await waitFor(() => {
      expect(screen.getByText(/cancelled by user/i)).toBeInTheDocument();
    });
  });

  it("degrades safely when provider is unavailable while dashboard remains usable", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AssistantLauncher>
        <CustomerOverviewPage />
      </AssistantLauncher>
    );

    await user.click(screen.getByRole("button", { name: /open assistant/i }));
    await user.click(screen.getByLabelText(/simulate provider outage/i));
    await user.type(
      screen.getByLabelText(/ask fincore assistant/i),
      "Show my balances"
    );
    await user.click(screen.getByRole("button", { name: /send prompt/i }));

    expect(
      await screen.findByText(/ai assistant provider is currently unavailable/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /close fincore assistant/i })
    );
    expect(
      await screen.findByRole("heading", { name: /customer dashboard/i })
    ).toBeInTheDocument();
  });

  it("keeps core workflows usable when AI is disabled", async () => {
    renderWithProviders(
      <AssistantLauncher>
        <CustomerOverviewPage />
      </AssistantLauncher>,
      { providerProps: { initialAiEnabled: false } }
    );

    expect(
      await screen.findByRole("heading", { name: /customer dashboard/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/primary operating wallet/i)
    ).toBeInTheDocument();
  });
});

