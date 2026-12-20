import { getAddress, isHash, toHex, type Address, type Hex } from "viem";
import { z } from "zod";
import { ensure, parse } from "../domain/amount";
import {
  type Config,
  type Step,
  type Plan,
  plan,
  testHash,
  lot,
} from "../domain/bridge";
import { hashOf } from "../domain/vault";
import { configuredClient, inspectBridge } from "./bridge-read";
import type { Provider } from "./wallet";

export type Session = {
  p: Provider;
  zc: Provider;
  owner: Address;
  mainnet: boolean;
};
function providers() {
  const n = (
    window as Window & {
      noirwallet?: {
        isNoirWallet?: boolean;
        ethereum?: Provider;
        zcash?: Provider;
      };
    }
  ).noirwallet;
  ensure(
    n?.isNoirWallet && n.ethereum?.request && n.zcash?.request,
    "Unlock NoirWallet and enable both networks.",
  );
  return { p: n.ethereum, zc: n.zcash };
}
async function bound(
  s?: Session,
  live = s?.mainnet ?? false,
): Promise<Session> {
  const { p, zc } = providers();
  ensure(!s || (p === s.p && zc === s.zc), "NoirWallet changed.");
  const a = await p.request({
    method: s ? "eth_accounts" : "eth_requestAccounts",
  });
  ensure(
    Array.isArray(a) && a[0] && (!s || s.owner === getAddress(a[0])),
    "Account changed. Reconnect.",
  );
  ensure(
    (await p.request({ method: "eth_chainId" })) === (live ? "0x38" : "0x61"),
    live
      ? "Select BSC mainnet (56) in NoirWallet."
      : "Select BSC Testnet (97) in NoirWallet.",
  );
  return { p, zc, mainnet: live, owner: getAddress(a[0]) };
}
export async function connectBridge(cfg: Config) {
  const s = await bound(undefined, !!cfg.mainnet);
  const v = await inspectBridge(configuredClient(cfg), cfg, s.owner);
  await bound(s);
  return { s, v };
}
async function zAddress(s: Session, connect: boolean) {
  const r = z.object({ transparent: z.string() }).parse(
    await s.zc.request({
      method: connect ? "zcash_requestAccounts" : "zcash_getAccounts",
    }),
  );
  if (s.mainnet) hashOf(r.transparent, "return");
  else testHash(r.transparent);
  return r.transparent;
}
export type Review = Plan & {
  k: Step;
  owner: Address;
  expires: number;
  expiry: bigint;
  refund?: string;
  fee: bigint;
  gas?: bigint;
  price?: bigint;
};
export async function review(
  cfg: Config,
  s: Session,
  k: Step,
  previous?: Review,
): Promise<Review> {
  await bound(s);
  ensure(s.mainnet === !!cfg.mainnet, "Network changed.");
  const c = configuredClient(cfg),
    v = await inspectBridge(c, cfg, s.owner);
  const refund =
    k === "deposit" || k === "redeem"
      ? await zAddress(s, !previous)
      : undefined;
  const call = plan(v, k, refund);
  const item = {
    ...call,
    k,
    refund,
    owner: s.owner,
    expiry: v.expiry,
    expires: Date.now() + 60000,
  };
  if (previous) {
    ensure(
      previous.k === k &&
        previous.owner === s.owner &&
        previous.to === call.to &&
        previous.label === call.label &&
        previous.refund === refund &&
        previous.expiry === v.expiry &&
        Date.now() < previous.expires,
      "Review changed or expired.",
    );
    if (k === "draw" && v.approved === lot) item.data = previous.data;
    ensure(item.data === previous.data, "Call changed. Review again.");
  }
  if (k === "deposit") {
    const balance = z
      .object({
        transparent: z.string(),
        accounts: z
          .array(z.object({ synced: z.boolean().optional() }))
          .optional(),
      })
      .parse(await s.zc.request({ method: "zcash_getBalance", params: [] }));
    const estimate = z.object({ fee: z.string(), maxAmount: z.string() }).parse(
      await s.zc.request({
        method: "zcash_getMaxTransfer",
        params: [
          { to: item.to, feeTier: "standard", fundingSource: "transparent" },
        ],
      }),
    );
    const fee = parse(estimate.fee, 8);
    ensure(
      balance.accounts?.[0]?.synced !== false &&
        fee <= 10000n &&
        parse(balance.transparent, 8, true) >= lot + fee &&
        parse(estimate.maxAmount, 8, true) >= lot,
      "Check sync, ZEC balance and fee.",
    );
    return { ...item, fee };
  }
  ensure(item.data);
  const req = {
    to: getAddress(item.to),
    account: s.owner,
    value: 0n,
    data: item.data,
  };
  const [estimated, price, balance] = await Promise.all([
    c.estimateGas(req),
    c.getGasPrice(),
    c.getBalance({ address: s.owner }),
  ]);
  const gas = (estimated * 12n) / 10n,
    fee = gas * price;
  ensure(
    fee > 0n &&
      fee <= (s.mainnet ? 100000000000000n : 10000000000000000n) &&
      fee <= balance,
    "Check BNB gas balance or gas cap.",
  );
  await c.call({ ...req, gas, gasPrice: price });
  return { ...item, fee, gas, price };
}
export async function send(
  cfg: Config,
  s: Session,
  r: Review,
  mark: () => void,
) {
  const current = await review(cfg, s, r.k, r);
  ensure(current.fee <= r.fee, "Fee increased. Review again.");
  await bound(s);
  if (r.refund)
    ensure((await zAddress(s, false)) === r.refund, "Zcash account changed.");
  ensure(Date.now() < r.expires, "Review expired.");
  mark();
  if (r.k === "deposit") {
    const id = await s.zc.request({
      method: "zcash_sendTransaction",
      params: [{ to: r.to, amount: "0.003", fundingSource: "transparent" }],
    });
    ensure(
      typeof id === "string" && /^[0-9a-f]{64}$/i.test(id),
      "Check Noir history. Do not resend.",
    );
    return id.toLowerCase();
  }
  const hash = await s.p.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: s.owner,
        to: r.to,
        value: "0x0",
        data: r.data,
        chainId: s.mainnet ? "0x38" : "0x61",
        gas: toHex(current.gas!),
        gasPrice: toHex(current.price!),
      },
    ],
  });
  ensure(typeof hash === "string" && isHash(hash), "Check BSC history.");
  return hash;
}
export async function settled(
  cfg: Config,
  owner: Address,
  to: string,
  data: Hex,
  hash: string,
) {
  ensure(isHash(hash));
  const c = configuredClient(cfg);
  ensure((await c.getChainId()) === (cfg.mainnet ? 56 : 97));
  const [t, r, b] = await Promise.all([
    c.getTransaction({ hash }),
    c.getTransactionReceipt({ hash }),
    c.getBlock({ blockTag: "finalized" }),
  ]);
  ensure(
    t.from.toLowerCase() === owner.toLowerCase() &&
      t.to &&
      getAddress(t.to) === getAddress(to) &&
      t.input === data &&
      t.value === 0n &&
      t.blockHash === r.blockHash &&
      r.transactionHash === hash &&
      r.blockNumber <= b.number &&
      (await c.getBlock({ blockNumber: r.blockNumber })).hash === r.blockHash,
    "Pending or mismatched transaction. Verify in Noir.",
  );
  return r.status;
}
