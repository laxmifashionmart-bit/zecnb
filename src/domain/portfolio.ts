import { unit, ensure } from "./amount";
export type Fill = {
  buy: boolean;
  quantity: bigint;
  usdt: bigint;
  fee: bigint;
  gas: bigint;
};
export function position(fills: Fill[], current: bigint, price?: bigint) {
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
    entry: qty ? (cost * unit) / qty : null,
    unrealized: price ? (price * qty) / unit - cost : null,
  };
}
