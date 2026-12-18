import { type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress } from "viem";
import { markets, candles, frame } from "@/adapters/markets";
import { balance, read, snapshot, fresh } from "@/adapters/bsc";
import { verifyPublic } from "@/adapters/settlement";
import { previewEnabled, preview, track } from "@/adapters/funding";
import { ensure, json, raw } from "@/domain/amount";
import { address, integer, publicReceipt } from "@/domain/evidence";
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
  if (process.env.VERCEL_ENV === "production") return false;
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
  mode: "read-only",
  funding: previewEnabled(),
  writes: false,
  approval: false,
  return: false,
  reason: "Execution disabled in this build",
});
export async function GET(req: NextRequest, ctx: Context) {
  const path = (await ctx.params).action.join("/");
  if (path === "health") return reply(health());
  try {
    if (!(await permit()))
      return reply({ error: "Back off for one minute" }, 429);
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
      "purchase",
      "return",
    ].includes(path)
  )
    return reply(health(), 403);
  try {
    if (!(await permit())) return reply({}, 429);
    const data = await body(req);
    if (path === "quote") {
      const { spend, account } = z
        .object({ spend: integer, account: address.optional() })
        .strict()
        .parse(data);
      const result = await read(async (c) => {
        const s = await snapshot(
          c,
          raw(spend),
          account ? getAddress(account) : undefined,
        );
        ensure(fresh(s.time));
        return s;
      });
      return reply(result);
    }
    if (path === "balances") {
      const { account } = z.object({ account: address }).strict().parse(data);
      return reply(
        await read(async (c) => {
          const block = await c.getBlock({ blockTag: "finalized" });
          ensure((await c.getChainId()) === 56 && fresh(block.timestamp));
          return {
            ...(await balance(c, getAddress(account), block.number)),
            time: block.timestamp,
            block: block.number,
          };
        }),
      );
    }
    if (path === "verify") {
      const e = publicReceipt.parse(data);
      return reply({ result: await read((c) => verifyPublic(c, e)) });
    }
    if (path === "funding/preview") {
      if (!previewEnabled())
        return reply({ error: "Registered dry preview unavailable" }, 403);
      const p = z
        .object({
          recipient: address,
          refund: z.string().refine(transparent),
          amount: integer,
          cap: integer,
          deadline: z.iso.datetime(),
          slip: z.number().int().min(0).max(500),
        })
        .strict()
        .parse(data);
      return reply(await preview({ ...p, recipient: getAddress(p.recipient) }));
    }
    if (path === "funding/status") {
      const p = z
        .object({
          deposit: z.string().refine(transparent),
          signature: z.string().min(60).max(150),
        })
        .strict()
        .parse(data);
      return reply(await track(p.deposit, p.signature));
    }
    return reply({}, 404);
  } catch (e) {
    return e instanceof z.ZodError || e instanceof SyntaxError
      ? reply({ error: "Invalid request" }, 400)
      : reply({ error: "Check unavailable. No action taken." }, 503);
  }
}
