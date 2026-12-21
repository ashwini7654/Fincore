import type { CurrencyCode, Transaction } from "./types";

const CURRENCY_LOCALES: Record<CurrencyCode, string> = {
  USD: "en-US",
  EUR: "en-IE",
  GBP: "en-GB",
};

export function formatCurrency(
  amountCents: number,
  currency: CurrencyCode = "USD"
): string {
  const formatter = new Intl.NumberFormat(CURRENCY_LOCALES[currency], {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(amountCents / 100);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

/**
 * Mitigates CSV formula injection by prefixing cells that begin with
 * spreadsheet control characters (`=`, `+`, `-`, `@`, tab, CR).
 */
export function escapeCsvCell(value: string | number | boolean): string {
  const raw = String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = formulaSafe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildTransactionsCsv(transactions: Transaction[]): string {
  const headers = [
    "Reference",
    "Date",
    "Counterparty",
    "Direction",
    "Amount",
    "Currency",
    "Status",
    "Category",
    "Description",
    "Data Notice",
  ];
  const rows = transactions.map((tx) => [
    tx.reference,
    tx.createdAt,
    tx.counterpartyName,
    tx.direction,
    (tx.amountCents / 100).toFixed(2),
    tx.currency,
    tx.status,
    tx.category,
    tx.description,
    "SIMULATED_SYNTHETIC_DATA",
  ]);
  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\n");
}

