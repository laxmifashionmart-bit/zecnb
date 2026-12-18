import {
  encodeFunctionData,
  decodeFunctionData,
  erc20Abi,
  isAddressEqual,
  type Address,
  type Hex,
} from "viem";
import { abi, router, USDT, paths } from "../domain/registry";
import { ensure, sec, seconds } from "../domain/amount";
import { decision, type Terms } from "../domain/order";
import { fresh, snapshot, type RPC } from "./bsc";
export type Call = {
  chainId: number;
  account: Address;
  to: Address;
  data: Hex;
  value: bigint;
};
export function construct(
  t: Terms,
  q: bigint,
  index: number,
  block: bigint,
  now = seconds(Date.now()),
  binding = 0n,
) {
  const path = paths[index];
  ensure(
    path && fresh(block, now) && t.expiry > block && t.expiry > now,
    "Stale quote or expired order",
  );
  const { min, reason } = decision(q, t.floor, t.slip, binding);
  ensure(!reason, "Minimum no longer available");
  const deadline = sec(block + 90n < t.expiry ? block + 90n : t.expiry);
  const data = encodeFunctionData({
    abi,
    functionName: "swapExactTokensForTokens",
    args: [t.spend, min, path, t.recipient, deadline],
  });
  return {
    chainId: 56,
    account: t.recipient,
    to: router,
    data,
    value: 0n,
    min,
    deadline,
    index,
  };
}
export function validate(
  call: Call,
  t: Terms,
  expected: { min: bigint; deadline: bigint; index: number },
) {
  ensure(
    call.chainId === 56 &&
      isAddressEqual(call.to, router) &&
      isAddressEqual(call.account, t.recipient) &&
      call.value === 0n,
  );
  const decoded = decodeFunctionData({ abi, data: call.data });
  ensure(decoded.functionName === "swapExactTokensForTokens");
  const [spend, min, path, to, deadline] = decoded.args;
  ensure(
    spend === t.spend &&
      min === expected.min &&
      min >= t.floor &&
      to === t.recipient &&
      deadline === expected.deadline &&
      deadline <= t.expiry,
  );
  ensure(
    paths[expected.index]?.join() === path.join() &&
      call.data ===
        encodeFunctionData({
          abi,
          functionName: decoded.functionName,
          args: decoded.args,
        }),
  );
}
export function approval(t: Terms, current: bigint, revoke = false): Call {
  ensure(revoke || current < t.spend);
  const amount = revoke || current > 0n ? 0n : t.spend;
  return {
    chainId: 56,
    account: t.recipient,
    to: USDT,
    value: 0n,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [router, amount],
    }),
  };
}
export async function simulate(
  c: RPC,
  t: Terms,
  delivery: bigint,
  gasAlreadyPaid = 0n,
) {
  ensure(delivery >= t.delivery && gasAlreadyPaid >= 0n);
  const s = await snapshot(c, t.spend, t.recipient);
  const best = s.routes
    .filter((r) => r.eligible)
    .sort((a, b) => (a.q > b.q ? -1 : 1))[0];
  ensure(
    best &&
      s.balances &&
      s.balances.usdt >= t.spend &&
      s.balances.allowance >= t.spend,
  );
  const tx = construct(t, best.q, best.index, s.time);
  validate(tx, t, tx);
  const call = { account: tx.account, to: tx.to, data: tx.data, value: 0n };
  const gas = ((await c.estimateGas(call)) * 125n) / 100n;
  const gasPrice = (s.gasPrice * 125n) / 100n;
  ensure(
    gas * gasPrice + gasAlreadyPaid <= t.gas &&
      gas * gasPrice <= s.balances.bnb,
  );
  const { data } = await c.call({ ...call, gas, gasPrice });
  ensure(data && fresh(s.time) && seconds(Date.now()) < tx.deadline);
  return { ...tx, gas, gasPrice };
}
