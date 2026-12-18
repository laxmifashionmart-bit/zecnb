import type { Address } from "viem";
import { type Proof, validateProof } from "./proof";
import { raw, unit, ensure } from "./amount";
export type Fill = {
  buy: boolean;
  quantity: bigint;
  usdt: bigint;
  fee: bigint;
  gas: bigint;
};
export function position(fills: Fill[], current: bigint, price?: bigint) {
  return calculate(fills, current, unit, price);
}
function calculate(
  fills: Fill[],
  current: bigint,
  scale: bigint,
  price?: bigint,
) {
  let qty = 0n,
    cost = 0n,
    realized = 0n,
    gas = 0n;
  for (const f of fills) {
    ensure(f.quantity > 0n && f.usdt > 0n && f.gas >= 0n && f.fee >= 0n);
    gas += f.gas;
    if (f.buy) {
      qty += f.quantity;
      cost += f.usdt + f.fee;
    } else {
      if (f.quantity > qty) return null;
      const basis = (cost * f.quantity) / qty;
      cost -= basis;
      qty -= f.quantity;
      realized += f.usdt - f.fee - basis;
    }
  }
  if (current !== qty || !fills.length) return null;
  return {
    qty,
    gas,
    realized,
    entry: qty ? (cost * scale) / qty : null,
    unrealized: price ? (price * qty) / scale - cost : null,
  };
}

// Requires independently verified receipts in block order. Entry and realized
// values use USDT base units. Embedded swap fees are already in the deltas.
export function verifiedPosition(
  target: Address,
  account: Address,
  decimals: number,
  receipts: Proof[],
  balance: bigint,
  price?: bigint,
) {
  ensure(Number.isInteger(decimals) && decimals >= 0 && decimals <= 36);
  const ids = new Set<string>();
  const fills: Fill[] = [];
  for (const p of receipts) {
    if (
      p.chain !== 56 ||
      p.recipient !== account ||
      p.target !== target ||
      p.status !== "completed"
    )
      continue;
    const hash = p.purchase.toLowerCase();
    if (p.decimals !== decimals || ids.has(hash)) return null;
    validateProof(p);
    ids.add(hash);
    const buy = p.side === "buy";
    fills.push({
      buy,
      quantity: raw(buy ? p.received : p.spend),
      usdt: raw(buy ? p.spend : p.received),
      gas: raw(p.gasWei),
      fee: 0n,
    });
  }
  return calculate(fills, balance, 10n ** BigInt(decimals), price);
}
