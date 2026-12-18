import { formatUnits, maxUint256 } from "viem";
type Unit<T extends string> = bigint & { readonly unit: T };
export type Zatoshis = Unit<"zat">;
export type Tokens = Unit<"token">;
export type Wei = Unit<"wei">;
export type Bps = Unit<"bps">;
export type Seconds = Unit<"seconds">;
export type Millis = number & { readonly unit: "ms" };
export function ensure(
  condition: unknown,
  reason = "Invalid value",
): asserts condition {
  if (!condition) throw Error(reason);
}
export function raw(s: string, zero = false) {
  ensure(
    typeof s === "string" && s.length <= 78 && /^(0|[1-9]\d*)$/.test(s),
    "Invalid integer",
  );
  const v = BigInt(s);
  ensure(v <= maxUint256 && (zero || v > 0n), "Outside protocol bounds");
  return v;
}
export function parse(s: string, d = 18, zero = false) {
  ensure(
    Number.isInteger(d) &&
      d >= 0 &&
      d <= 36 &&
      typeof s === "string" &&
      s.length <= 115 &&
      /^(0|[1-9]\d*)(\.\d+)?$/.test(s),
    "Enter a plain decimal amount",
  );
  const [a, b = ""] = s.split(".");
  ensure(b.length <= d, "Too many decimals");
  return raw((a + b.padEnd(d, "0")).replace(/^0+(?=\d)/, ""), zero);
}
export const token = (s: string) => parse(s) as Tokens;
export function zat(s: string) {
  const n = parse(s, 8);
  ensure(n <= 2100000000000000n);
  return n as Zatoshis;
}
export const wei = (s: string) => parse(s) as Wei;
export function bps(s: string) {
  const n = raw(s, true);
  ensure(n < 10000n, "Slippage must be below 10000 bps");
  return n as Bps;
}
export function sec(n: bigint) {
  ensure(n > 0n && n < 10000000000n, "Expected Unix seconds");
  return n as Seconds;
}
export function seconds(ms: number) {
  ensure(Number.isSafeInteger(ms) && ms >= 1e12 && ms < 1e13);
  return sec(BigInt(Math.floor((ms as Millis) / 1000)));
}
export const unit = 10n ** 18n;
export const priceCeiling = (spend: bigint, min: bigint) =>
  (spend * unit) / min;
export function fmt(n: bigint, d = 18, digits = 5) {
  const [a, b = ""] = formatUnits(n, d).split(".");
  return a + (digits ? "." + b.slice(0, digits).padEnd(2, "0") : "");
}
export const json = (obj: unknown) =>
  JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? String(v) : v));
