import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import React from "react";
import { FinCoreProvider, type FinCoreProviderProps } from "@/lib/fincore-context";

interface CustomRenderOptions extends Omit<RenderOptions, "wrapper"> {
  providerProps?: Omit<FinCoreProviderProps, "children">;
}

export function renderWithProviders(
  ui: React.ReactElement,
  { providerProps, ...options }: CustomRenderOptions = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <FinCoreProvider skipInitialDelay {...providerProps}>
          {children}
        </FinCoreProvider>
      </QueryClientProvider>
    );
  }

  return render(ui, { wrapper: Wrapper, ...options });
}

