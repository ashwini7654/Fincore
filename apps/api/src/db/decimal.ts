/**
 * Fixed-precision decimal helpers backed by BigInt scaled to 4 fractional digits
 * (matches PostgreSQL `NUMERIC(19, 4)`). Never uses IEEE-754 floating-point math.
 */

const SCALE = 10_000n;
const SCALE_DIGITS = 4;

export function parseDecimalToScaled(value: string): bigint {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal money string: "${value}"`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]) * SCALE;
  const fracStr = (match[3] ?? "").padEnd(SCALE_DIGITS, "0");
  const frac = BigInt(fracStr);
  return sign * (whole + frac);
}

export function formatScaledToDecimal(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(SCALE_DIGITS, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export function addDecimals(a: string, b: string): string {
  return formatScaledToDecimal(
    parseDecimalToScaled(a) + parseDecimalToScaled(b)
  );
}

export function subtractDecimals(a: string, b: string): string {
  return formatScaledToDecimal(
    parseDecimalToScaled(a) - parseDecimalToScaled(b)
  );
}

