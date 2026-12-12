export const MICROS_PER_UNIT = 1_000_000;
export const MICROS_PER_UNIT_BIG = 1_000_000n;

export class MicrosParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MicrosParseError';
  }
}

export interface ParseMicrosOptions {
  allowNegative?: boolean;
  allowZero?: boolean;
  maxDecimals?: number;
  label?: string;
}

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Parses a human-entered decimal string into integer micros without float arithmetic.
 * More decimal places than `maxDecimals` are rejected rather than silently rounded.
 */
export function parseDecimalToMicros(
  value: string | number | null | undefined,
  options: ParseMicrosOptions = {},
): number | null {
  const { allowNegative = false, allowZero = true, maxDecimals = 6, label = 'value' } = options;
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '') return null;
  const match = DECIMAL_PATTERN.exec(text);
  if (!match) throw new MicrosParseError(`${label} is not a valid decimal number.`);
  const sign = match[1] === '-' ? -1 : 1;
  if (sign < 0 && !allowNegative) throw new MicrosParseError(`${label} cannot be negative.`);
  const whole = match[2] ?? '0';
  // Trailing zeros do not add precision: 1.230000 is the same value as 1.23.
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > maxDecimals) {
    throw new MicrosParseError(
      `${label} has more than ${maxDecimals} decimal places (UNSUPPORTED_DECIMAL_SCALE).`,
    );
  }
  const padded = fraction.padEnd(maxDecimals, '0');
  const micros = Number(whole) * MICROS_PER_UNIT + Number(padded);
  if (!Number.isSafeInteger(micros)) throw new MicrosParseError(`${label} is too large.`);
  const signed = sign * micros;
  if (!allowZero && signed === 0) throw new MicrosParseError(`${label} must be greater than zero.`);
  return signed;
}

export function microsToDecimalString(micros: number, maxDecimals = 6): string {
  const negative = micros < 0;
  const absolute = Math.abs(micros);
  const whole = Math.trunc(absolute / MICROS_PER_UNIT);
  const fraction = String(absolute % MICROS_PER_UNIT)
    .padStart(6, '0')
    .slice(0, maxDecimals);
  const trimmed = fraction.replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${trimmed ? `.${trimmed}` : ''}`;
}

export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new Error('Division by zero.');
  const negative = numerator < 0n !== denominator < 0n;
  const absoluteNumerator = numerator < 0n ? -numerator : numerator;
  const absoluteDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = (absoluteNumerator * 2n + absoluteDenominator) / (2n * absoluteDenominator);
  return negative ? -quotient : quotient;
}

export function multiplyMicros(left: number, right: number): number {
  return Number(divRoundHalfUp(BigInt(left) * BigInt(right), MICROS_PER_UNIT_BIG));
}

export function isSafeMicros(value: number): boolean {
  return Number.isSafeInteger(value);
}
