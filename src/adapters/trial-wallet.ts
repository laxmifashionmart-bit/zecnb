import {
  erc20Abi,
  formatUnits,
  getAddress,
  isHash,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  bound,
  verifyPoolCall,
  zaccount,
  fee,
  type Session,
  type Source,
} from "./pool-wallet";
import { readTrial, type TrialReader } from "./trial-read";
import { trialAbi, runtimeHash } from "../domain/trial-code";
import {
  trialCall,
  wrapped,
  deposit,
  minimum,
  factory,
  due,
  principal,
  type Position,
  type Action,
  type Pair,
} from "../domain/trial";
import { USDT } from "../domain/registry";
import { ensure, raw } from "../domain/amount";
import { hashOf } from "../domain/vault";
import { z } from "zod";
import type { PoolInfo } from "./pool-market";
const cap = 1000000000000000n;
export async function inspect(s: Session, party: Pair): Promise<Position> {
  await bound(s.p, s.owner);
  const v = await readPosition(party, s.owner);
  await bound(s.p, s.owner);
  return v;
}
export function verifyTrialCall(s: Session, hash: Hex, to: Address, data: Hex) {
  return readTrial("Receipt verification", (c) =>
    verifyPoolCall(s, hash, to, data, c),
  );
}
export function readPosition(party: Pair, account: Address) {
  return readTrial("Finalized loan lookup", (c) => snapshot(c, party, account));
}
async function snapshot(
  c: TrialReader,
  party: Pair,
  account: Address,
): Promise<Position> {
  ensure(
    account === party.lender || account === party.borrower,
    "Select one of the two loan accounts in Noir.",
  );
  const block = await c.getBlock({ blockTag: "finalized" });
  ensure(
    Math.abs(Date.now() - Number(block.timestamp) * 1000) < 90000,
    "Stale finalized BSC block. Refresh before continuing.",
  );
  const blockNumber = block.number;
  const token = (address: Address, owner = account) =>
    c.readContract({
      abi: erc20Abi,
      address,
      blockNumber,
      functionName: "balanceOf",
      args: [owner],
    });
  const allowance = (address: Address) =>
    c.readContract({
      abi: erc20Abi,
      address,
      blockNumber,
      functionName: "allowance",
      args: [account, party.address],
    });
  const [
    code,
    stable,
    collateralCode,
    fac,
    usdt,
    zec,
    stableApproval,
    zecApproval,
    bnb,
  ] = await Promise.all([
    c.getCode({ address: party.address, blockNumber }),
    c.getCode({ address: USDT, blockNumber }),
    c.getCode({ address: wrapped, blockNumber }),
    c.getCode({ address: factory, blockNumber }),
    token(USDT),
    token(wrapped),
    allowance(USDT),
    allowance(wrapped),
    c.getBalance({ address: account, blockNumber }),
  ]);
  ensure(
    stable &&
      keccak256(stable) ===
        "0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59",
    "USDT bytecode changed.",
  );
  ensure(
    collateralCode &&
      keccak256(collateralCode) ===
        "0x8b3384c4d2591cd6d4030d02f44508fe33e1cd854b3b40cc05f5da4945360eeb",
    "Omni token code changed.",
  );
  let state = -1,
    expiry = 0n,
    pledged = 0n;
  if (code && code !== "0x") {
    ensure(keccak256(code) === runtimeHash, "Unknown loan code. Stop.");
    const [l, b, k, t, x] = await c.readContract({
      address: party.address,
      abi: trialAbi,
      blockNumber,
      functionName: "terms",
    });
    ensure(
      l === party.lender && b === party.borrower,
      "Incorrect loan participants.",
    );
    state = k;
    expiry = t;
    pledged = x;
    if (state === 1)
      ensure(
        (await token(USDT, party.address)) >= principal,
        "Loan cash unavailable.",
      );
    if (state === 2)
      ensure(
        x >= minimum &&
          x <= deposit &&
          (await token(wrapped, party.address)) >= x,
        "Collateral unavailable.",
      );
  } else
    ensure(
      fac &&
        keccak256(fac) ===
          "0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989",
      "Unrecognized deployment factory.",
    );
  ensure(
    (await c.getBlock({ blockNumber })).hash === block.hash,
    "Finalized BSC block changed. Retry the read.",
  );
  return {
    party,
    account,
    state,
    expiry,
    pledged,
    usdt,
    zec,
    stableApproval,
    zecApproval,
    bnb,
    now: block.timestamp,
  };
}
const quote = z.object({
  to: z.string().optional(),
  relay: z.string().optional(),
  time: z.number(),
  gas: z.string(),
  protocol: z.string(),
  depositFee: z.string(),
  block: z.string(),
});
type Quote = z.infer<typeof quote>;
async function post(body: object) {
  const r = await fetch("/api/trial-bridge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  ensure(
    r.ok,
    "Could not verify Omni, its fee or its return route. Do not resend.",
  );
  return r.json();
}
export const status = (id: string) =>
  post({ action: "status", id }) as Promise<{
    status: string;
    recipient?: string;
    destination?: string;
  }>;
async function terms(
  v: Position,
  refund: string,
  incoming: boolean,
  sourceFee?: string,
) {
  const q = quote.parse(
    await post({
      action: "quote",
      direction: incoming ? "in" : "out",
      account: v.account,
      refund,
      amount: String(incoming || v.zec > deposit ? deposit : v.zec),
      sourceFee,
    }),
  );
  ensure(
    Math.abs(Date.now() - q.time) < 60000 &&
      raw(q.protocol) <= 10000n &&
      raw(q.gas) <= 40000n,
    "Bridge quote stale or expensive.",
  );
  if (incoming) {
    ensure(
      q.to &&
        q.to !== refund &&
        q.relay &&
        raw(q.relay) <= 5000n &&
        raw(q.depositFee) <= 10000n,
    );
    hashOf(q.to, "return");
  }
  return q;
}
async function priceCheck() {
  const r = await fetch("/api/borrow", {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  ensure(r.ok, "Market check unavailable.");
  const ref = ((await r.json()) as PoolInfo).reference;
  ensure(
    ref &&
      ref.venues.length >= 2 &&
      Number.isSafeInteger(ref.price) &&
      Math.abs(Date.now() - ref.time) < 90000 &&
      BigInt(ref.price) * minimum * 40n >= principal,
    "Need a fresh reference of at least 500 USDT per ZEC for new risk.",
  );
  return ref.price / 1e8;
}
export async function checkTrial() {
  const [price, data] = await Promise.all([
    priceCheck(),
    post({ action: "check" }),
  ]);
  const q = z
    .object({
      incoming: z.string(),
      returned: z.string(),
      block: z.string(),
      time: z.number(),
    })
    .parse(data);
  const incoming = raw(q.incoming),
    returned = raw(q.returned);
  ensure(
    incoming >= minimum &&
      incoming <= deposit &&
      returned < incoming &&
      Math.abs(Date.now() - q.time) < 60000,
  );
  return { price, incoming, returned, block: q.block, time: q.time };
}
export type Plan = {
  action: Action;
  v: Position;
  label: string;
  to: string;
  source: Source;
  refund?: string;
  q?: Quote;
  price?: number;
  cost: bigint;
  data?: Hex;
  gas?: bigint;
  gasPrice?: bigint;
  expires: number;
};
export async function prepare(
  s: Session,
  party: Pair,
  action: Action,
  source: Source,
  prior?: Plan,
): Promise<Plan> {
  const v = await inspect(s, party);
  const common = { action, v, source, expires: Date.now() + 90000 };
  const price = ["deploy", "fund", "bridge", "draw"].includes(action)
    ? await priceCheck()
    : undefined;
  if (action === "fund" || action === "draw" || action === "deploy")
    await post({ action: "health" });
  if (action === "bridge") {
    ensure(
      s.owner === party.borrower && v.state === 1 && v.expiry > v.now + 3600n,
      "Require funded offer with over an hour left.",
    );
    ensure(
      !v.zec && v.usdt >= due - principal && v.bnb >= 100000000000000n,
      "Start with zero Omni ZEC. Reserve 0.00075 USDT for interest and 0.0001 BNB for gas.",
    );
    const refund = await zaccount(s, !prior);
    const q = await terms(v, refund, true, prior?.q?.relay);
    const cost = await fee(s, q.to!, source, deposit);
    return {
      ...common,
      refund,
      q,
      price,
      cost,
      to: q.to!,
      label: "Send 0.003 native ZEC through Omni",
    };
  }
  const refund = action === "exit" ? await zaccount(s, !prior) : undefined;
  const q = refund ? await terms(v, refund, false) : undefined;
  const tx = trialCall(
    v,
    action,
    q && refund ? { to: refund, gas: raw(q.gas) } : undefined,
  );
  const call = { to: tx.to, account: s.owner, data: tx.data, value: 0n };
  const [estimate, gasPrice] = await readTrial("Gas estimate", (c) =>
    Promise.all([c.estimateGas(call), c.getGasPrice()]),
  );
  const gas = (estimate * 13n) / 10n,
    cost = gas * gasPrice;
  ensure(
    gasPrice > 0n && cost <= cap && cost <= v.bnb,
    "Insufficient BNB or fee exceeds 0.001 BNB per call.",
  );
  return { ...common, ...tx, q, refund, price, gas, gasPrice, cost };
}
export function checkPlan(a: Plan, b: Plan) {
  ensure(
    a.v.account === b.v.account &&
      a.v.party.address === b.v.party.address &&
      a.action === b.action &&
      a.v.state === b.v.state &&
      a.v.expiry === b.v.expiry &&
      a.v.stableApproval === b.v.stableApproval &&
      a.v.zecApproval === b.v.zecApproval &&
      a.to === b.to &&
      a.refund === b.refund &&
      a.source === b.source &&
      a.label === b.label &&
      a.q?.gas === b.q?.gas &&
      a.q?.protocol === b.q?.protocol &&
      a.q?.depositFee === b.q?.depositFee &&
      a.q?.relay === b.q?.relay &&
      Date.now() < a.expires,
    "Offer, allowance or route changed. Review again.",
  );
  if (a.price)
    ensure(
      b.price && b.price >= a.price * 0.995,
      "Reference fell. Review again.",
    );
  if (a.action === "draw" && a.to === a.v.party.address) {
    // Only the rolling deadline can change. Always sign the exact original bytes.
    ensure(
      a.v.zec === b.v.zec && a.v.now + 120n > b.v.now + 15n,
      "Collateral or deadline changed.",
    );
  } else ensure(a.data === b.data, "Call changed. Review again.");
  ensure(
    b.v.bnb >= (a.data ? a.cost : 0n) &&
      (!a.data
        ? b.cost <= a.cost
        : b.gas! <= a.gas! && b.gasPrice! <= a.gasPrice!),
    "Gas or fee increased. Review again.",
  );
}
export async function confirmTrial(s: Session, a: Plan, mark: () => void) {
  const b = await prepare(s, a.v.party, a.action, a.source, a);
  checkPlan(a, b);
  if (a.data)
    await readTrial("Transaction simulation", (c) =>
      c.call({
        account: s.owner,
        to: getAddress(a.to),
        data: a.data!,
        gas: a.gas!,
        gasPrice: a.gasPrice!,
        value: 0n,
      }),
    );
  if (a.action === "bridge") {
    const [, , state, expiry] = await readTrial("Latest offer check", (c) =>
      c.readContract({
        address: a.v.party.address,
        abi: trialAbi,
        functionName: "terms",
        blockTag: "latest",
      }),
    );
    ensure(state === 1 && expiry === a.v.expiry, "Offer changed. Do not send.");
  }
  if (a.refund)
    ensure((await zaccount(s)) === a.refund, "Zcash account changed.");
  await bound(s.p, s.owner);
  ensure(Date.now() < a.expires, "Review expired.");
  mark();
  if (!a.data) {
    const id = await s.zc!.request({
      method: "zcash_sendTransaction",
      params: [
        { to: a.to, amount: formatUnits(deposit, 8), fundingSource: a.source },
      ],
    });
    ensure(
      typeof id === "string" && /^[a-f0-9]{64}$/i.test(id),
      "Check Noir activity before retrying.",
    );
    return id;
  }
  const id = await s.p.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: s.owner,
        to: a.to,
        value: "0x0",
        chainId: "0x38",
        data: a.data,
        gas: toHex(a.gas!),
        gasPrice: toHex(a.gasPrice!),
      },
    ],
  });
  ensure(
    typeof id === "string" && isHash(id),
    "Check Noir activity before retrying.",
  );
  return id;
}
