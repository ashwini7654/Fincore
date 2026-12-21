import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FinCore — Simulated Digital Finance Platform",
  description:
    "Digital wallet, double-entry ledger, and payment processing platform (synthetic data only).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}

