"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { z } from "zod";
import { LockKeyhole, RefreshCw, ArrowDown } from "lucide-react";
import "./exchange.css";
import { GasTopUp } from "./gas-topup";
import { Estimate } from "@/components/route-estimate";
import { Funding } from "@/components/funding";
import { buyPlan, type Selection } from "@/domain/buy";
import { Chart } from "@/components/market";
import {
  Selector,
  Watch,
  Favorite,
  Contract,
  useAsset,
  usePrice,
  usd,
  short,
  type Item,
  link,
} from "@/components/tokens";
import {
  Wallets,
  SourceChoice,
  useWallet,
  api,
  type WalletState,
} from "@/components/wallets";
import { account } from "@/adapters/wallet";
import { type Snapshot, type Review } from "@/adapters/engine";
import { assets, USDT, WBNB, CAKE } from "@/domain/registry";
import {
  parse,
  zat,
  wei,
  bps,
  json,
  ensure,
  raw,
  seconds,
} from "@/domain/amount";
import {
  assertCall,
  approve,
  swap,
  checkPath,
  contract,
  stable,
  spender,
  type Wire,
  type Side,
  type Path,
} from "@/domain/market";
import { seal, unlock } from "@/storage/vault";
import { decision } from "@/domain/order";
import type { preview } from "@/adapters/funding";

const initial = {
  spend: "",
  minimum: "",
  cap: "",
  slip: "50",
  expiry: "",
  gas: "",
};
const ticket = z
  .object({
    spend: z.string(),
    minimum: z.string(),
    cap: z.string(),
    slip: z.string(),
    expiry: z.string(),
    gas: z.string(),
  })
  .strict();
const reasons = {
  no_route: "No eligible PancakeSwap route.",
  thin_liquidity: "Insufficient liquidity or price impact above the limit.",
  unsupported_behavior:
    "Simulation failed. Transfers or sales may be restricted or taxed.",
  unverified: "Unverified implementation or token behavior.",
  temporarily_unavailable: "RPC or simulation unavailable. Check again.",
  below_minimum: "Below your minimum. Purchase skipped.",
  insufficient_balance:
    "Connect a wallet with enough of the input token to simulate this trade.",
  eligible: "",
};
const amount = (n?: string | bigint, d = 18) =>
  n !== undefined ? formatUnits(BigInt(n), d) : "—";
const routeName = (p: Path, item: Item) =>
  p.path
    .map((a) =>
      a === USDT
        ? "USDT"
        : a === WBNB
          ? "WBNB"
          : a === stable
            ? "USDC"
            : a === item.address
              ? item.symbol
              : short(a),
    )
    .join(" → ");
function units(s: string, d?: number) {
  try {
    return d == null ? 0n : parse(s, d);
  } catch {
    return 0n;
  }
}
type Dry = Awaited<ReturnType<typeof preview>> & { id: string };
type Quote = Wire<Snapshot>;
type Market = { item: Item; side: Side; gas?: boolean };
export default function Trade() {
  const w = useWallet();
  const [checkout, open] = useState<Selection>();
  const [draft, remember] = useState<typeof initial>();
  const status = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ zecBuys?: boolean; funding: boolean }>("health"),
  });
  const [m, M] = useState<Market>(),
    [error, E] = useState(""),
    [tab, T] = useState(false);
  useEffect(() => {
    function load() {
      open(undefined);
      remember(undefined);
      const q = new URLSearchParams(location.search);
      try {
        ensure(!q.has("chain") || q.get("chain") === "56");
        const address = q.has("token") ? contract(q.get("token")!) : CAKE;
        M({
          gas: q.get("gas") === "1",
          item: assets.find((a) => a.address === address) ?? {
            address,
            symbol: "Token",
            name: "Unverified contract",
          },
          side: q.get("side") === "sell" && address !== USDT ? "sell" : "buy",
        });
        E("");
      } catch {
        M(undefined);
        E("Invalid BSC contract or chain. Select a contract on chain 56.");
      }
    }
    load();
    window.addEventListener("popstate", load);
    return () => window.removeEventListener("popstate", load);
  }, []);
  function choose(item: Item, side: Side = m?.side ?? "buy") {
    remember(undefined);
    if (item.address === USDT) side = "buy";
    M({ item, side });
    T(false);
    E("");
    const source =
      w.source === "shielded" &&
      new URLSearchParams(location.search).get("source") === "shielded"
        ? "&source=shielded"
        : "";
    window.history.pushState(
      null,
      "",
      link(item.address, side === "sell") + source,
    );
  }
  if (checkout)
    return (
      <Funding
        w={w}
        selection={checkout}
        back={() => {
          open(undefined);
          window.scrollTo(0, 0);
        }}
      />
    );
  return (
    <main className="terminal page stack">
      <div className="flex spread tradeHeader">
        <div className="flex">
          <h1>Trade</h1>
          <span className="badge">
            <i />
            {status.isPending
              ? "Checking network"
              : status.data?.zecBuys
                ? "Mainnet · ZEC buys"
                : "Read-only"}
          </span>
          <small>BNB Smart Chain · 56</small>
        </div>
        <Wallets w={w} />
      </div>
      {error && (
        <section className="box stack">
          <p>{error}</p>
          <Selector pick={choose} scope={w.evm?.a} />
        </section>
      )}
      {!m && !error && (
        <div className="box stack tradeLoading" aria-busy="true">
          <small>Loading market…</small>
          <div aria-hidden="true" />
        </div>
      )}
      {m && (
        <>
          <div className="tabs" role="group" aria-label="Trade workspace">
            <button
              aria-pressed={!tab}
              onClick={() => T(false)}
              className={!tab ? "active" : ""}
            >
              Order
            </button>
            <button
              aria-pressed={tab}
              onClick={() => T(true)}
              className={tab ? "active" : ""}
            >
              Chart & routes
            </button>
          </div>
          <div className={"workspace " + (tab ? "chartOpen" : "")}>
            <Watch selected={m.item.address} pick={choose} scope={w.evm?.a} />
            <Terminal
              key={m.item.address + m.side}
              w={w}
              m={m}
              draft={draft}
              checkout={(selection, terms) => {
                remember(terms);
                open(selection);
                window.scrollTo(0, 0);
              }}
              choose={choose}
              compare={() => T(true)}
            />
          </div>
        </>
      )}
    </main>
  );
}
function Terminal({
  w,
  m,
  choose,
  compare,
  draft,
  checkout,
}: {
  w: WalletState;
  m: Market;
  choose: (i: Item, s?: Side) => void;
  compare: () => void;
  draft?: typeof initial;
  checkout: (selection: Selection, terms: typeof initial) => void;
}) {
  const scope = w.evm?.a,
    target = m.item.address,
    side = m.side,
    buy = side === "buy",
    only = target === USDT;
  const [f, F] = useState(draft ?? initial),
    [now, U] = useState(0),
    [msg, M] = useState(""),
    [key, K] = useState(""),
    [notice, N] = useState(""),
    [busy, P] = useState(false),
    [dry, V] = useState<Dry>(),
    [existing, H] = useState(false),
    [review, R] = useState<{ id: string; data: Wire<Review> }>(),
    [accepted, A] = useState(false);
  const asset = useAsset(target, scope),
    a = asset.data?.asset,
    item = a ?? m.item,
    price = usePrice(target).data;
  const wallet = existing || !buy;
  const identity = json([
    target,
    side,
    scope,
    w.noir?.refund,
    w.source,
    f.cap,
    f.slip,
    existing,
    f.spend,
  ]);
  const current =
    dry && dry.id === identity && dry.expires > now ? dry : undefined;
  const from = buy ? "USDT" : item.symbol,
    out = buy ? item.symbol : "USDT",
    d = buy ? a?.decimals : 18,
    input = buy ? 18 : a?.decimals;
  const spend =
      buy && !f.spend && current ? raw(current.net) : units(f.spend, input),
    floor = only ? spend : units(f.minimum, d);
  const slip =
    /^(0|[1-9]\d{0,2})$/.test(f.slip) && Number(f.slip) <= 500
      ? Number(f.slip)
      : -1;
  const request = json({
    chain: 56,
    token: target,
    side,
    spend,
    floor: floor || undefined,
    slip,
    account: scope,
    existing: wallet,
  });
  const [ready, D] = useState("");
  useEffect(() => {
    const t = setTimeout(() => D(request), 420);
    return () => clearTimeout(t);
  }, [request]);
  useEffect(() => {
    const tick = () => U(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    K("");
    N("");
    M("");
    V(undefined);
    R(undefined);
    A(false);
  }, [scope, w.noir]);
  const quotes = useQuery({
    queryKey: ["quote", request],
    queryFn: ({ signal }) => api<Quote>("quote", JSON.parse(request), signal),
    enabled: !!a && !!spend && slip >= 0 && ready === request,
    refetchInterval: 15000,
    gcTime: 0,
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () =>
      api<{ funding: boolean; zecBuys?: boolean; publicFunding?: boolean }>(
        "health",
      ),
  });
  const s = quotes.isError ? undefined : quotes.data,
    best = s?.best;
  const fresh =
    !!s &&
    now / 1000 - Number(s.time) <= 20 &&
    now / 1000 >= Number(s.time) - 3;
  const q = only ? spend : best ? raw(best.q) : 0n;
  const gas = BigInt(s?.gas ?? 0),
    allowance = BigInt(s?.wallet?.allowance ?? 0);
  const reviewId = json([
    identity,
    f,
    s?.best?.path,
    s?.best?.fees,
    s?.best?.q,
    s?.min,
    allowance,
    s?.gasPrice,
  ]);
  const exact =
    review?.id === reviewId &&
    s?.state === "eligible" &&
    fresh &&
    Number(review.data.deadline) > now / 1000
      ? review.data
      : undefined;
  const mainnet = !!(
    buy &&
    !wallet &&
    health.data?.publicFunding &&
    (only || health.data?.zecBuys)
  );
  const insufficientZec =
    mainnet &&
    w.noir &&
    units(f.cap, 8) > 0n &&
    units(f.cap, 8) >= units(w.noir.balance[w.source], 8);
  const gasRequired = units(f.gas, 18) || (fresh ? gas : 0n);
  const insufficientBnb =
    mainnet &&
    !only &&
    w.evm &&
    w.balances.data &&
    (BigInt(w.balances.data.bnb) === 0n ||
      gasRequired > BigInt(w.balances.data.bnb));
  let reason = "",
    limit = 0n;
  try {
    ensure(
      !asset.isError && !quotes.isError,
      "Contract or quote unavailable. Check the address and retry.",
    );
    ensure(a, "Checking BSC contract…");
    if (f.spend) parse(f.spend, input);
    if (f.minimum && !only) parse(f.minimum, d);
    if (f.cap && !wallet) zat(f.cap);
    if (mainnet && f.cap)
      ensure(
        zat(f.cap) < 5000000n,
        "Enter ZEC below 0.05 to leave room for the fee.",
      );
    if (mainnet && !only && w.evm)
      ensure(
        !w.balances.isError && w.balances.data,
        "Check your BNB balance before reviewing a purchase.",
      );
    ensure(
      !insufficientZec && !insufficientBnb,
      "Adjust your order to fit your wallet balances.",
    );
    bps(f.slip);
    ensure(slip >= 0, "Maximum slippage is 500 bps.");
    const auto = mainnet && !f.spend;
    if (auto) {
      ensure(only || floor, "Enter a minimum in " + out + ".");
      ensure(only || (f.gas && wei(f.gas) > 0n), "Enter a BNB gas budget.");
      ensure(
        only || Date.parse(f.expiry) > now + 1800000,
        "Allow at least 30 minutes for settlement.",
      );
      ensure(
        f.cap && zat(f.cap) < 5000000n,
        "Enter ZEC below 0.05 to leave room for the fee.",
      );
    }
    if (!auto) {
      ensure(
        spend,
        wallet
          ? "Enter the amount to trade."
          : "Enter ZEC to request a guaranteed USDT budget, or set a fixed USDT budget.",
      );
      ensure(s, "Comparing PancakeSwap V2 and V3…");
      ensure(fresh, "Quote stale. Check again.");
      ensure(
        s.asset.address === target &&
          s.asset.code === a.code &&
          s.asset.implementation === a.implementation &&
          s.asset.decimals === a.decimals &&
          s.account === scope &&
          s.side === side &&
          s.spend === String(spend),
        "Asset changed. Refresh contract details.",
      );
      ensure(s.state === "eligible", reasons[s.state]);
      ensure(floor, "Enter a minimum in " + out + ".");
      limit = only ? spend : decision(q, floor, BigInt(slip)).min;
      ensure(
        limit <= q && limit === BigInt(s.min),
        "Below your minimum. Funding blocked.",
      );
      ensure(scope, "Connect BSC to check your balance and gas.");
      if (!only) {
        ensure(
          gas && s.wallet && BigInt(s.wallet.bnb) >= gas,
          "Insufficient BNB for gas. Top up before funding.",
        );
        ensure(
          f.gas && wei(f.gas) >= gas,
          "Set a BNB limit that covers the gas estimate.",
        );
        ensure(
          Date.parse(f.expiry) > now + (wallet ? 90000 : 1800000),
          wallet
            ? "Allow at least 90 seconds."
            : "Allow at least 30 minutes for settlement.",
        );
      }
    }
    if (mainnet)
      ensure(
        f.cap && zat(f.cap) < 5000000n,
        "Enter ZEC below 0.05 to leave room for the fee.",
      );
    if (!wallet && !mainnet) {
      ensure(
        w.source === "transparent" && !w.confidential,
        "Private funding is unavailable in public preview mode.",
      );
      ensure(w.noir && f.cap, "Connect Noir and set a ZEC ceiling.");
      ensure(
        health.data?.funding,
        "1Click dry pricing unavailable. Approved credentials required.",
      );
    }
  } catch (e) {
    reason = e instanceof Error ? e.message : "Invalid terms";
  }
  const exactInput = buy && !wallet && !f.spend;
  const canSize =
    exactInput &&
    !!a &&
    !!scope &&
    !!w.noir &&
    !mainnet &&
    w.source === "transparent" &&
    !w.confidential &&
    !!health.data?.funding &&
    !!units(f.cap, 8) &&
    slip >= 0 &&
    !current;
  function start() {
    if (!a || !mainnet || reason) return;
    try {
      const plan = only
        ? undefined
        : buyPlan.parse({
            target: a.address,
            code: a.code,
            implementation: a.implementation,
            symbol: a.symbol,
            decimals: a.decimals,
            floor: String(floor),
            spend: spend ? String(spend) : undefined,
            slip,
            gasCap: String(wei(f.gas)),
            expiry: String(seconds(Date.parse(f.expiry))),
          });
      checkout({ plan, zec: f.cap, minimum: f.spend }, f);
    } catch {
      M("Check the contract, minimum, budget and trade expiry.");
    }
  }
  async function previewFunding() {
    if (
      !w.evm ||
      !w.noir ||
      w.source !== "transparent" ||
      w.confidential ||
      (!canSize && reason)
    )
      return;
    P(true);
    M("");
    A(false);
    try {
      const recipient = await account(w.evm.p, false, w.evm.a);
      const b = await w.noir.current(),
        cap = zat(f.cap);
      const v = await api<Dry>("funding/preview", {
        recipient,
        refund: w.noir.refund,
        amount: String(exactInput ? cap : spend),
        exactInput,
        cap: String(cap),
        deadline: new Date(Date.now() + 1200000).toISOString(),
        slip,
      });
      ensure(
        raw(v.amountIn) <= cap &&
          raw(v.net) >= spend &&
          parse(b.transparent, 8, true) >= raw(v.amountIn) &&
          v.expires > Date.now(),
      );
      V({ ...v, id: identity });
    } catch {
      M(
        "Funding preview unavailable. Check source funds and provider support.",
      );
    } finally {
      P(false);
    }
  }
  async function reviewWallet() {
    if (!w.evm || reason || !a) return;
    P(true);
    M("");
    try {
      const accountId = await account(w.evm.p, false, w.evm.a);
      const data = await api<Wire<Review>>("review", {
        chain: 56,
        token: target,
        side,
        account: accountId,
        spend: String(spend),
        floor: String(floor),
        slip,
        decimals: a.decimals,
        code: a.code,
        implementation: a.implementation,
        gasCap: String(wei(f.gas)),
        expiry: String(seconds(Date.parse(f.expiry))),
      });
      ensure(
        data.call.account === accountId &&
          data.min === String(limit) &&
          best &&
          data.route.q === best.q &&
          data.route.path.join() === best.path.join() &&
          data.route.fees.join() === best.fees.join(),
      );
      checkPath(data.route, target, side);
      const deadline = raw(data.deadline),
        now = seconds(Date.now());
      ensure(
        data.call.chainId === 56 &&
          data.call.value === "0" &&
          deadline > now &&
          deadline <= now + 90n &&
          deadline <= seconds(Date.parse(f.expiry)),
      );
      ensure(
        data.action ===
          (allowance === spend ? "swap" : allowance ? "reset" : "approve") &&
          raw(data.gas) * raw(data.gasPrice) <= wei(f.gas),
      );
      const expected =
        data.action === "swap"
          ? swap(accountId, data.route, spend, limit, deadline)
          : approve(accountId, data.route, allowance ? 0n : spend);
      assertCall({ ...data.call, value: 0n }, expected);
      await account(w.evm.p, false, accountId);
      R({ id: reviewId, data });
    } catch {
      M("Review failed or route changed. Check again. Nothing submitted.");
    } finally {
      P(false);
    }
  }
  async function vault(action: string) {
    try {
      ensure(scope);
      const name = "zecnb:live:56:" + scope;
      if (action === "delete") {
        localStorage.removeItem(name);
        N("Draft deleted.");
      } else if (action === "save") {
        localStorage.setItem(
          name,
          await seal(
            json({
              version: 2,
              scope,
              chain: 56,
              target,
              side,
              existing,
              shielded: !wallet && w.source === "shielded",
              confidential: !wallet && w.confidential,
              f,
              decimals: a?.decimals,
              code: a?.code,
              implementation: a?.implementation,
            }),
            key,
          ),
        );
        N("Encrypted on this device.");
      } else {
        const old = JSON.parse(
          await unlock(localStorage.getItem(name) || "", key),
        );
        ensure(old.scope === scope);
        if (
          old.version !== 2 ||
          old.chain !== 56 ||
          !a ||
          old.target !== target ||
          old.side !== side ||
          old.decimals !== a.decimals ||
          old.code !== a.code ||
          old.implementation !== a.implementation
        ) {
          N(
            "Read-only draft. Contract, version or account cannot be matched here. No action taken.",
          );
          return;
        }
        F(ticket.parse(old.f));
        H(old.existing === true);
        // A draft can request privacy again, never erase a stronger selection.
        // Authorization and the signed review are always separate.
        if (old.shielded === true) w.setSource("shielded");
        if (old.confidential === true) w.chooseConfidential(true);
        V(undefined);
        R(undefined);
        N("Draft restored. Review fresh prices.");
      }
    } catch {
      N("Check BSC account, browser storage and passphrase (12+ characters).");
    } finally {
      K("");
    }
  }
  const field = (k: keyof typeof f, title: string, placeholder = "0.00") => (
    <label className="field">
      {title}
      <input
        autoComplete="off"
        maxLength={115}
        inputMode={k === "expiry" ? undefined : "decimal"}
        type={k === "expiry" ? "datetime-local" : "text"}
        placeholder={placeholder}
        value={f[k]}
        onChange={(e) => {
          F({ ...f, [k]: e.target.value });
          if (["spend", "cap", "slip"].includes(k)) V(undefined);
          R(undefined);
          M("");
          A(false);
        }}
      />
    </label>
  );
  const select = (
    <div className="stack selectBlock">
      <small>{buy ? "You receive" : "You sell"}</small>
      <div className="row">
        <Selector item={item} pick={choose} scope={scope} />
        <Favorite item={item} scope={scope} />
      </div>
      <Contract address={target} />
    </div>
  );
  const refresh = (
    <button
      className="link row"
      aria-label="Refresh quote"
      onClick={() => {
        void asset.refetch();
        if (spend) void quotes.refetch();
      }}
    >
      <RefreshCw size={15} /> Check again
    </button>
  );
  return (
    <>
      <div className="center stack">
        <Chart key={target} item={item} />
        <section className="box stack" id="comparison">
          <div className="flex spread">
            <h3>Route comparison</h3>
            {refresh}
          </div>
          {only ? (
            <p>
              Funding only · USDT goes straight to your BSC account. No router
              or token approval.
            </p>
          ) : s ? (
            <>
              <small>
                PancakeSwap · block {s.blockNumber} ·{" "}
                {fresh
                  ? "valid for " +
                    Math.max(0, 20 - Math.floor(now / 1000 - Number(s.time))) +
                    "s"
                  : "stale"}{" "}
                {s.partial ? "· partial results" : ""}
              </small>
              {best && (
                <div className="winner">
                  <div className="split">
                    <b>
                      {best.venue} · {routeName(best, item)}
                    </b>
                    <em>
                      {amount(best.q, d)} {out}
                    </em>
                  </div>
                  <small>
                    {amount(best.impact, 2)}% impact · {best.gasUnits} gas
                    provision ·{" "}
                    {s.state === "eligible"
                      ? "Simulation passed"
                      : "Indicative only"}
                  </small>
                </div>
              )}
              {s.routes.length > 0 && (
                <details>
                  <summary>
                    Compare {s.routes.length}{" "}
                    {s.routes.length === 1 ? "quote" : "quotes"}
                  </summary>
                  <div className="stack space alternatives">
                    {s.routes.map((r, i) => (
                      <div key={i}>
                        <div className="split">
                          <b>
                            {r.venue} · {routeName(r, item)}
                          </b>
                          <strong>
                            {amount(r.q, d)} {out}
                          </strong>
                        </div>
                        <small>
                          {r.fees.length
                            ? r.fees.map((n) => n / 10000 + "%").join(" + ")
                            : "0.25% per hop"}{" "}
                          · {amount(r.impact, 2)}% impact · {r.gasUnits} gas ·{" "}
                          {r.liquid ? "Within depth limits" : "Thin liquidity"}
                        </small>
                        {r.pools.map((v) => (
                          <code key={v.address}>{v.address}</code>
                        ))}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <p className="note">
                {reasons[s.state] ||
                  "Ranked by output, then impact and gas. Gas shown separately."}
              </p>
            </>
          ) : (
            <p>
              {quotes.isError
                ? "Router unavailable."
                : spend
                  ? "Checking routes…"
                  : "Enter a spend to compare quotes at one block."}
            </p>
          )}
          <small>
            At most 1% of input depth and 1.5% impact including pool fees. V3
            depth uses active liquidity. Other venues are excluded.
          </small>
        </section>
        <section className="box stack">
          <h3>Token details</h3>
          <Contract address={target} />
          {price && (
            <small>
              {price.venue} · {usd(price.liquidity)} pool liquidity ·{" "}
              {price.source} · {new Date(price.asOf).toLocaleTimeString()}
            </small>
          )}
          <p>
            {a
              ? item.name +
                " · " +
                a.decimals +
                " decimals · block " +
                a.metadataBlock
              : "Contract verification pending"}
            {a?.proxy ? " · Upgradeable proxy detected" : ""}
          </p>
          <small>
            Simulations cannot guarantee future sales or detect every tax,
            rebase or upgrade. BNB pays gas. WBNB remains wrapped.
          </small>
          <a className="link" href="/orders">
            Track a transfer or view receipts →
          </a>
        </section>
      </div>
      <section className="box stack ticket">
        <div className="switch sides">
          {(["buy", "sell"] as const).map((v) => (
            <button
              key={v}
              disabled={only && v === "sell"}
              aria-pressed={v === side}
              className={v === side ? "chosen" : ""}
              onClick={() => choose(item, v)}
            >
              {v === "buy"
                ? existing
                  ? "Buy with USDT"
                  : "Buy with ZEC"
                : "Sell"}
            </button>
          ))}
        </div>
        {buy && !wallet && (mainnet || w.source === "shielded") && (
          <SourceChoice w={w} />
        )}
        {buy && !wallet && !only && (health.data?.publicFunding || m.gas) && (
          <GasTopUp
            key={json([scope, w.noir?.refund, w.source])}
            w={w}
            now={now}
            needed={gasRequired}
            orderZec={units(f.cap, 8)}
            canFund={health.data?.publicFunding === true}
            startOpen={!!m.gas}
            review={(selection) => checkout(selection, f)}
          />
        )}
        {buy && !existing && (
          <div className="pay">
            {field("cap", "You pay · ZEC")}
            {insufficientZec && (
              <p className="warn" role="alert">
                Insufficient {w.source} ZEC. Leave room for the network fee.
              </p>
            )}
            <small>
              {mainnet
                ? "0.05 ZEC maximum including fees"
                : "Deposit ceiling · ZEC network fee extra"}
            </small>
          </div>
        )}
        {!buy && select}
        {buy && !existing && (
          <div className="through">
            <ArrowDown size={15} />
            {only ? "1Click · BNB Chain" : "via BSC USDT"}
          </div>
        )}
        {buy && select}
        <div className="split quoteLine">
          <span>
            {price
              ? usd(price.usd) + " · " + usd(price.liquidity) + " liquidity"
              : "Market price"}
          </span>
          <small>
            {price
              ? price.source + " · " + new Date(price.asOf).toLocaleTimeString()
              : "Price unavailable"}
          </small>
        </div>
        {a?.proxy && <small>Proxy detected. Code may change.</small>}
        {only && (
          <small>
            Funding only · keep USDT on BSC. No token approval or swap.
          </small>
        )}
        {buy && !only && (
          <button
            className="link back"
            onClick={() => {
              H(!existing);
              M("");
              V(undefined);
              R(undefined);
              A(false);
            }}
          >
            {existing ? "Use ZEC funding" : "Use existing USDT · preview"}
          </button>
        )}
        {wallet && scope && !w.hide && (
          <small>
            Available{" "}
            {buy
              ? amount(w.balances.data?.usdt)
              : amount(asset.data?.balance ?? undefined, input)}{" "}
            {from}
          </small>
        )}
        {field(
          "spend",
          buy
            ? only
              ? "Minimum USDT to receive"
              : "Budget · USDT"
            : "Amount · " + from,
          current
            ? amount(current.net)
            : exactInput
              ? only
                ? "Set at review"
                : "Optional fixed spend"
              : "0.00",
        )}
        {mainnet && !only && (
          <small>
            Blank uses the guaranteed USDT minimum. Surplus stays in your
            wallet.
          </small>
        )}
        {buy &&
          !wallet &&
          units(f.cap, 8) > 0n &&
          units(f.cap, 8) < 5000000n && (
            <details>
              <summary>Compare 1Click routes</summary>
              <p className="note">
                Each estimate uses the entire ZEC amount. No wallet addresses
                are shared. BNB pays for approvals and swaps.
              </p>
              <div className="stack">
                {(only || (!health.data?.publicFunding && !m.gas)) && (
                  <Estimate action="gas" amount={units(f.cap, 8)} />
                )}
                {a && (
                  <Estimate
                    action="direct"
                    amount={units(f.cap, 8)}
                    token={target}
                    symbol={item.symbol}
                    decimals={a.decimals}
                  />
                )}
              </div>
            </details>
          )}
        {!only && field("minimum", "Your minimum · " + out)}
        <div className="stack estimate">
          <div className="split">
            <span>Estimated net</span>
            <strong data-testid="net">
              {q && fresh ? amount(q, d) : "—"} {out}
            </strong>
          </div>
          <div className="split">
            <span>{only ? "Funding minimum" : "Binding minimum"}</span>
            <em data-testid="binding">
              {limit && fresh ? amount(limit, d) : "—"} {out}
            </em>
          </div>
          {best && (
            <>
              <div className="split">
                <small>
                  {best.venue} · {routeName(best, item)}
                </small>
                <small>{amount(best.impact, 2)}% impact</small>
              </div>
              <button
                className="link back"
                onClick={() => {
                  compare();
                  requestAnimationFrame(() =>
                    document.getElementById("comparison")?.scrollIntoView(),
                  );
                }}
              >
                Compare routes →
              </button>
            </>
          )}
        </div>
        {s && s.state !== "eligible" && (
          <div className="flex">
            {refresh}
            <a className="link" href="/portfolio">
              Keep USDT
            </a>
            <button
              className="link"
              onClick={(e) =>
                e.currentTarget
                  .closest("section")
                  ?.querySelector<HTMLButtonElement>(".selectToken")
                  ?.click()
              }
            >
              Choose another token
            </button>
          </div>
        )}
        {!only && (
          <>
            <div className="inputGrid">
              {field("gas", "Gas limit · BNB")}
              {field("slip", "Slippage · bps")}
            </div>
            {insufficientBnb && (
              <p className="warn" role="alert">
                Insufficient BNB for this gas limit. Lower the budget or add
                BNB.
              </p>
            )}
            {field("expiry", "Latest trade · local time")}
            {mainnet && (
              <button
                className="link"
                onClick={() => {
                  const end = new Date(Date.now() + 7200000);
                  F({
                    ...f,
                    expiry: new Date(
                      end.getTime() - end.getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16),
                  });
                }}
              >
                Set expiry in 2 hours
              </button>
            )}
            <div className="split">
              <span>BNB provision</span>
              <strong>{gas ? amount(gas) : "—"} BNB</strong>
            </div>
          </>
        )}
        {current && (
          <div className="stack estimate">
            <b>Signed dry preview</b>
            <span>
              {amount(current.amountIn, 8)} ZEC → at least {amount(current.net)}{" "}
              USDT
            </span>
            <small>
              Expected surplus {amount(BigInt(current.estimate) - spend)} USDT ·{" "}
              {current.time ?? "Unknown"} seconds after confirmation · expires{" "}
              {new Date(current.expires).toLocaleTimeString()}. Withdrawal fee{" "}
              {current.withdrawFee ?? "unreported"} · refund fee{" "}
              {current.refundFee ?? "unreported"}.
            </small>
            <label>
              <input
                type="checkbox"
                checked={accepted}
                disabled={!!reason}
                onChange={(e) => A(e.target.checked)}
              />{" "}
              Accept {amount(spend)} USDT fixed budget
            </label>
            <button className="btn" disabled>
              Confirm funding · locked
            </button>
          </div>
        )}
        <details>
          <summary>Review route and fees</summary>
          <div className="stack note space">
            <Contract address={target} />
            {!wallet && (
              <span>
                ZEC → USDT · 1Click · {mainnet ? w.source : "transparent"}{" "}
                source. Final fees and total debit depend on the validated
                deposit address.
              </span>
            )}
            {best && (
              <>
                <b>{routeName(best, item)}</b>
                <code>{best.path.join(" → ")}</code>
                <span>Verified spender · {best.venue}</span>
                <code>{spender(best)}</code>
                {scope && !w.hide && (
                  <>
                    <span>Recipient</span>
                    <code>{scope}</code>
                    <span>
                      Allowance {amount(allowance, input)} {from}.{" "}
                      {allowance === spend
                        ? "Exact allowance."
                        : allowance
                          ? "Separate zero reset before exact approval."
                          : "Exact approval needed."}
                    </span>
                  </>
                )}
                <span>
                  {s?.simulation
                    ? buy
                      ? "Buy, approval and reverse sale simulated on an RPC overlay."
                      : "Exact sale simulated."
                    : "No verified simulation."}{" "}
                  Gas includes 25% headroom. Maximum swap lifetime 90 seconds.
                </span>
              </>
            )}
            <small>
              Search and chart services see queries and contracts. The RPC sees
              account and terms. BSC transfers, approvals and swaps are public.
            </small>
          </div>
        </details>
        <p role="status" className="note formStatus">
          {reason ||
            (wallet
              ? "Preview only · Existing balances cannot be spent here."
              : mainnet
                ? "Review the route and fees before sending ZEC."
                : "Transparent preview · 1Click receives the refund and destination addresses.")}
        </p>
        <button
          className="btn"
          disabled={
            busy ||
            (quotes.isFetching && wallet) ||
            (!!reason && !canSize) ||
            !!current
          }
          onClick={mainnet ? start : wallet ? reviewWallet : previewFunding}
        >
          {!mainnet && <LockKeyhole size={16} />}
          {busy
            ? "Checking…"
            : mainnet
              ? only
                ? "Continue to mainnet funding"
                : "Review ZEC purchase"
              : wallet
                ? "Review exact call"
                : "Preview funding"}
        </button>
        {msg && <p role="alert">{msg}</p>}
        {exact && (
          <section className="stack estimate">
            <h3>Review {exact.action}</h3>
            <code>{exact.call.to}</code>
            <small>
              0 BNB value · {exact.gas} gas · {exact.call.data.slice(0, 10)} ·
              chain 56
            </small>
            <details>
              <summary>Calldata</summary>
              <code data-testid="calldata">{exact.call.data}</code>
            </details>
            <small>
              Existing balances are review-only. Start a new ZEC-funded purchase
              to enable wallet confirmation.
            </small>
          </section>
        )}
        <small>
          {mainnet
            ? only
              ? "USDT arrives directly in your BSC wallet."
              : "Each BSC step needs separate approval. Below your minimum, the USDT stays in your wallet."
            : "No transfer requested."}{" "}
          <a className="link" href="/privacy">
            Privacy &amp; terms
          </a>
        </small>
        <a
          className="link"
          href={w.source === "shielded" ? "/fund?source=shielded" : "/fund"}
        >
          Fund USDT or resume an order →
        </a>
        <details>
          <summary>Remember this draft</summary>
          <div className="stack space">
            <small>
              A separate passphrase of 12+ characters encrypts one draft per BSC
              account. Saving replaces your previous draft.
            </small>
            <input
              type="password"
              aria-label="Draft passphrase"
              placeholder="Draft passphrase"
              autoComplete="new-password"
              value={key}
              onChange={(e) => K(e.target.value)}
            />
            <div className="flex">
              {["save", "restore", "delete"].map((k) => (
                <button key={k} className="link" onClick={() => vault(k)}>
                  {k}
                </button>
              ))}
            </div>
            {notice}
          </div>
        </details>
        <div className="flex spread auxiliaryLinks">
          <a href="/testnet">Testnet</a>
          <a href="/demo">Trade simulation</a>
        </div>
      </section>
    </>
  );
}
