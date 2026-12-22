import { custodyProof } from "@/adapters/custody-proof";
import { allowTrial } from "@/domain/trial-origin";
import { omniRequest, checkTrialRoute } from "@/adapters/omni";
import { poolInfo } from "@/adapters/pool-market";
import { loanRequest } from "@/adapters/loan-routes";
import { buying } from "@/adapters/buy";
import { trade, pilot, pilotEnabled, payload } from "@/adapters/pilot";
import { vercelBudget } from "@/adapters/firewall";
import { type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress } from "viem";
import { markets, candles, frame } from "@/adapters/markets";
import { settlementBalance, read, fresh } from "@/adapters/bsc";
import { verify } from "@/adapters/verify";
import { receipts } from "@/domain/proof";
import { bscHistoryNotice } from "@/domain/pilot";
import { metadata } from "@/adapters/asset";
import { market, prepare } from "@/adapters/engine";
import { discover, info, history } from "@/adapters/discovery";
import { contract, v3, policy } from "@/domain/market";
import { router, USDT } from "@/domain/registry";
import { erc20Abi } from "viem";
import { previewEnabled, preview, track, original } from "@/adapters/funding";
import { ensure, json, raw } from "@/domain/amount";
import { address, integer } from "@/domain/evidence";
import { transparent } from "@/domain/zcash";
type Context = { params: Promise<{ action: string[] }> };
function reply(data: unknown, status = 200, cache = false) {
  return new Response(json(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cache ? "public,max-age=20" : "private,no-store",
    },
  });
}
let last = 0,
  count = 0;
async function permit() {
  const slot = Math.floor(Date.now() / 60000);
  const url = process.env.UPSTASH_REDIS_REST_URL,
    token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    const k = "zecnb:rate:" + slot;
    const r = await fetch(url + "/pipeline", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", k],
        ["EXPIRE", k, 120],
      ]),
      signal: AbortSignal.timeout(2500),
      redirect: "error",
    });
    return r.ok && (await r.json())[0].result <= 240;
  }
  if (process.env.VERCEL_ENV === "production") {
    if (url || token) return false;
    return vercelBudget();
  }
  if (last !== slot) {
    last = slot;
    count = 0;
  }
  return ++count <= 180;
}
async function body(req: NextRequest) {
  ensure(req.headers.get("content-type")?.split(";")[0] === "application/json");
  ensure(Number(req.headers.get("content-length") || 0) <= 16384 && req.body);
  const reader = req.body.getReader(),
    decoder = new TextDecoder();
  let n = 0,
    str = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > 16384) {
      await reader.cancel();
      throw Error();
    }
    str += decoder.decode(value, { stream: true });
  }
  return JSON.parse(str + decoder.decode());
}
const health = () => ({
  mode: buying() && pilotEnabled() ? "zec-buys" : "read-only",
  zecBuys: buying() && pilotEnabled(),
  zecPilot: pilotEnabled(),
  publicFunding: pilotEnabled(),
  inviteRequired: false,
  funding: previewEnabled(),
  writes: false,
  approval: false,
  return: false,
  reason:
    "Server-side sends disabled. Check zecBuys for wallet-confirmed purchases.",
});
export async function GET(req: NextRequest, ctx: Context) {
  const path = (await ctx.params).action.join("/");
  if (path === "health") return reply(health());
  try {
    if (!(await permit()))
      return reply({ error: "Back off for one minute" }, 429);
    if (path === "borrow" && !req.nextUrl.search)
      return reply(await poolInfo());
    if (path === "markets" && !req.nextUrl.search)
      return reply(await markets(), 200, true);
    if (path === "candles" && [...req.nextUrl.searchParams.keys()].length === 1)
      return reply(
        await candles(frame.parse(req.nextUrl.searchParams.get("period"))),
        200,
        true,
      );
    return reply({}, 404);
  } catch {
    return reply({ error: "History unavailable" }, 503);
  }
}
export async function POST(req: NextRequest, ctx: Context) {
  const path = (await ctx.params).action.join("/");
  const origin = req.headers.get("origin");
  const trusted =
    process.env.APP_ORIGIN ||
    (process.env.CODEX_PREVIEW_HOST
      ? "https://" + process.env.CODEX_PREVIEW_HOST
      : undefined);
  const host = req.headers.get("host");
  const local =
    !!host &&
    /^(localhost|127[.]0[.]0[.]1)(:[0-9]{1,5})?$/.test(host) &&
    origin === "http://" + host;
  if (
    !origin ||
    !(local || (trusted && origin === trusted)) ||
    req.headers.get("sec-fetch-site") === "cross-site" ||
    req.nextUrl.search
  )
    return reply({}, 403);
  if (
    [
      "funding/prepare",
      "funding/send",
      "approve",
      "sell",
      "revoke",
      "purchase",
      "return",
    ].includes(path)
  )
    return reply(health(), 403);
  try {
    if (!(await permit())) return reply({}, 429);
    const data = await body(req);
    if (path === "custody-proof") {
      if (
        !allowTrial(origin) ||
        origin !== (local ? "http://" : "https://") + host
      )
        return reply({}, 403);
      return reply(await custodyProof(data));
    }

    if (path === "trial-bridge") {
      if (
        !allowTrial(origin) ||
        origin !== (local ? "http://" : "https://") + host
      )
        return reply({}, 403);
      if (
        z
          .object({ action: z.literal("check") })
          .strict()
          .safeParse(data).success
      )
        return reply(await checkTrialRoute());
      return reply(await omniRequest(data));
    }
    if (path === "borrow") return reply(await loanRequest(data));
    if (path === "zec-buy") {
      if (!pilotEnabled())
        return reply({ error: "Mainnet funding unavailable" }, 403);
      return reply(
        await trade(data, req.headers.get("x-zecnb-session") ?? undefined),
      );
    }
    if (path === "pilot") {
      if (!pilotEnabled())
        return reply({ error: "Mainnet funding unavailable" }, 403);
      const result = await pilot(
        payload.parse(data),
        req.headers.get("x-zecnb-session") ?? undefined,
      );
      return reply(result, "error" in result ? 403 : 200);
    }
    if (path === "discover") {
      const p = z
        .object({
          query: z
            .string()
            .trim()
            .max(64)
            .regex(/^[^\p{C}]*$/u),
          mode: z.enum(["new", "trending"]),
          page: z.number().int().min(1).max(10),
        })
        .strict()
        .parse(data);
      return reply(await discover(p.query, p.mode, p.page, req.signal));
    }
    const base = z
      .object({ chain: z.literal(56), token: address.transform(contract) })
      .strict();
    const holding = base.extend({
      account: address.transform(contract).optional(),
    });
    if (path === "price")
      return reply(await info(base.parse(data).token, req.signal));
    if (path === "history") {
      const { token, period } = base.extend({ period: frame }).parse(data);
      return reply(await history(token, period, req.signal));
    }
    if (path === "asset") {
      const { token, account } = holding.parse(data);
      return reply(
        await read(async (c) => {
          const block = await c.getBlock({ blockTag: "finalized" });
          ensure(fresh(block.timestamp));
          const m = await metadata(c, token, block.number, account);
          const allowances = account
            ? await Promise.all(
                [router, v3].map(async (spender) => ({
                  spender,
                  amount: await c.readContract({
                    abi: erc20Abi,
                    address: token,
                    blockNumber: block.number,
                    functionName: "allowance",
                    args: [account, spender],
                  }),
                })),
              )
            : [];
          return { ...m, allowances, time: block.timestamp };
        }),
      );
    }
    if (path === "review") {
      const p = base
        .extend({
          account: address.transform(contract),
          side: z.enum(["buy", "sell"]),
          decimals: z.number().int().min(0).max(36),
          code: z.string().regex(/^0x[0-9a-f]{64}$/),
          implementation: z.string().regex(/^0x[0-9a-f]{64}$/),
          spend: integer,
          floor: integer,
          gasCap: integer,
          expiry: integer,
          slip: z.number().int().min(0).max(500),
        })
        .parse(data);
      return reply(
        await read((c) =>
          prepare(
            c,
            {
              version: 2,
              chain: 56,
              side: p.side,
              target: p.token,
              account: p.account,
              policy,
              source: "wallet",
              settlement: USDT,
              decimals: p.decimals,
              code: p.code as `0x${string}`,
              implementation: p.implementation as `0x${string}`,
              spend: raw(p.spend),
              floor: raw(p.floor),
              slip: BigInt(p.slip),
              expiry: raw(p.expiry),
              depositCap: 0n,
              gasCap: raw(p.gasCap),
            },
            p.account,
          ),
        ),
      );
    }
    if (path === "quote") {
      const p = holding
        .extend({
          side: z.enum(["buy", "sell"]),
          spend: integer,
          floor: integer.optional(),
          slip: z.number().int().min(0).max(500),
          existing: z.boolean().optional(),
        })
        .parse(data);
      return reply(
        await read(async (c) => {
          const s = await market(c, {
            target: p.token,
            account: p.account,
            side: p.side,
            spend: raw(p.spend),
            floor: p.floor ? raw(p.floor) : 1n,
            slip: BigInt(p.slip),
            existing: p.existing,
          });
          ensure(fresh(s.time));
          return s;
        }),
      );
    }
    if (path === "balances") {
      const { account } = z.object({ account: address }).strict().parse(data);
      return reply(
        await read(async (c) => {
          const block = await c.getBlock({ blockTag: "finalized" });
          ensure((await c.getChainId()) === 56 && fresh(block.timestamp));
          return {
            ...(await settlementBalance(c, getAddress(account), block.number)),
            time: block.timestamp,
            block: block.number,
          };
        }),
      );
    }
    if (path === "verify") {
      const e = receipts.parse(data);
      return reply({ result: await read((c) => verify(c, e)) });
    }
    if (path === "funding/preview") {
      if (!previewEnabled())
        return reply({ error: "Registered dry preview unavailable" }, 403);
      const p = z
        .object({
          recipient: address,
          refund: z.string().refine(transparent),
          amount: integer,
          exactInput: z.boolean().optional(),
          cap: integer,
          deadline: z.iso.datetime(),
          slip: z.number().int().min(0).max(500),
        })
        .strict()
        .parse(data);
      return reply(await preview({ ...p, recipient: getAddress(p.recipient) }));
    }
    if (path === "funding/status") {
      if (!previewEnabled())
        return reply({ error: "Use recovery on /fund." }, 403);
      const p = z
        .object({
          deposit: z.string().refine(transparent),
          signature: z.string().min(60).max(150),
          order: original.optional(),
        })
        .strict()
        .parse(data);
      return reply(await track(p.deposit, p.signature, p.order));
    }
    return reply({}, 404);
  } catch (e) {
    if (
      (path === "pilot" || path === "zec-buy") &&
      e instanceof Error &&
      [
        "1Click session required.",
        "Mainnet purchases paused.",
        "Unexpected Zcash deposit deadline.",
        "Provider minimum below your USDT floor.",
        "Provider minimum below your BNB floor.",
        "Provider amounts do not match the funded order.",
        "Check the original Zcash ID. The provider record does not match.",
        bscHistoryNotice,
        "Recheck shielded inputs and delivery on the original record.",
        "Expired quote",
        "Quote expired. Restart the review.",
        "Deposit is not unused.",
        "Different deposit",
        "Unusable deposit",
        "Unexpected provider terms",
        "Invalid signature",
        "Allow at least 30 minutes for settlement.",
        "No eligible route at your minimum. Check the token, price and liquidity.",
        "Insufficient BNB or gas budget.",
        "Market or account changed",
        "Stale or blocked market",
        "Insufficient gas or simulation",
        "Below minimum",
        "Cumulative gas cap exceeded",
        "BNB budget exceeded.",
        "Wait for pending BSC transactions.",
        "Only an approval can be recovered.",
        "Wait for the original review to expire and BSC to finalize.",
        "Nonce or allowance changed. Keep this step pending and check the original transaction.",
        "Verified delivery or available USDT insufficient.",
      ].includes(e.message)
    )
      return reply({ reason: e.message }, 409);
    if (
      path === "pilot" &&
      !(e instanceof z.ZodError || e instanceof SyntaxError)
    ) {
      const failure = e instanceof Error ? e.message : "";
      const reason =
        failure === "Rate limited"
          ? "1Click is rate limiting requests. Wait a minute and check again."
          : failure === "Provider unavailable"
            ? "1Click could not process the request. Check the amount and try again later."
            : "Could not verify 1Click or BNB Chain. Check again later.";
      return reply({ reason }, failure === "Rate limited" ? 429 : 503);
    }
    return e instanceof z.ZodError || e instanceof SyntaxError
      ? reply({ error: "Invalid request" }, 400)
      : reply({ error: "Check unavailable. No action taken." }, 503);
  }
}
