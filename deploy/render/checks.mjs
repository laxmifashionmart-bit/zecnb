import { readFileSync } from "node:fs";
const files = new Map(
  Object.entries({
    "/demo": ["index.html", "text/html; charset=utf-8"],
    "/demo/style.css": ["style.css", "text/css"],
    "/demo/logo.svg": ["logo.svg", "image/svg+xml"],
    "/demo/wave.svg": ["wave.svg", "image/svg+xml"],
    "/demo/run.json": ["run.json", "application/json"],
    "/demo/replay.js": ["replay.js", "text/javascript"],
  }).map(([path, [file, type]]) => [
    path,
    { type, body: readFileSync(new URL("./demo/" + file, import.meta.url)) },
  ]),
);
import { createServer } from "node:http";

const bsc = "https://bsc-dataseed.bnbchain.org/";
const zcash = "https://api.blockchair.com/zcash/stats";

function check(condition) {
  if (!condition) throw new Error("Invalid provider response");
}

async function json(request, endpoint, init) {
  const response = await request(endpoint, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(6500),
  });
  check(response.ok);
  return response.json();
}

async function rpc(request, method, params) {
  const data = await json(request, bsc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  check(data.jsonrpc === "2.0" && data.id === 1 && !data.error);
  return data.result;
}

function tip(height, timestamp, maxAgeMs, now) {
  check(
    Number.isSafeInteger(height) && height > 0 && Number.isFinite(timestamp),
  );
  const age = now - timestamp;
  return {
    status: age < -30000 || age > maxAgeMs ? "stale-or-clock-skew" : "recent",
    height,
    blockTime: new Date(timestamp).toISOString(),
  };
}

async function readBsc(request, clock) {
  check((await rpc(request, "eth_chainId", [])) === "0x38");
  const block = await rpc(request, "eth_getBlockByNumber", [
    "finalized",
    false,
  ]);
  check(
    /^0x[0-9a-f]{64}$/i.test(block.hash) &&
      /^0x[0-9a-f]+$/i.test(block.number) &&
      /^0x[0-9a-f]+$/i.test(block.timestamp),
  );
  return tip(
    Number(block.number),
    Number(block.timestamp) * 1000,
    120000,
    clock(),
  );
}

async function readZcash(request, clock) {
  const { data, context } = await json(request, zcash);
  check(context.code === 200 && /^[0-9a-f]{64}$/i.test(data.best_block_hash));
  check(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(data.best_block_time));
  const time = Date.parse(data.best_block_time.replace(" ", "T") + "Z");
  return tip(data.best_block_height, time, 1800000, clock());
}

// Run only on demand. A single shared promise bounds traffic during a burst.
export function monitor(request = fetch, clock = Date.now) {
  let pending;
  let next = 0;
  return () => {
    if (!pending || clock() >= next) {
      next = Infinity;
      const unavailable = () => ({ status: "unavailable" });
      pending = Promise.all([
        readBsc(request, clock).catch(unavailable),
        readZcash(request, clock).catch(unavailable),
      ]).then(([bscFinalized, zcashExplorer]) => {
        const checked = clock();
        next = checked + 60000;
        return {
          checkedAt: new Date(checked).toISOString(),
          bscFinalized,
          zcashExplorer,
        };
      });
    }
    return pending;
  };
}

const bridge = {
  service: "ZECNB bridge preflight",
  mode: "read-only",
  mainnetBridgeReady: false,
  depositsEnabled: false,
  reason:
    "Bridge evidence is from isolated local chains. No signing or relay service. Do not send funds.",
};

export function server(observe = monitor()) {
  return createServer(async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    const send = (code, data) => {
      res.writeHead(code);
      res.end(JSON.stringify(data, null, 2) + "\n");
    };
    if (!["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Allow", "GET, HEAD");
      return send(405, { error: "Read only" });
    }
    const file = files.get(req.url);
    if (file) {
      res.setHeader("content-type", file.type);
      res.setHeader(
        "content-security-policy",
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      res.setHeader("referrer-policy", "no-referrer");
      res.end(file.body);
      return;
    }
    switch (req.url) {
      case "/healthz":
        return send(200, { process: "running" });
      case "/readyz":
        return send(503, bridge);
      case "/":
        return send(200, {
          ...bridge,
          networkChecks: "/status",
          loanReplay: "/demo",
        });
      case "/status":
        try {
          return send(200, { ...bridge, observations: await observe() });
        } catch {
          return send(503, { ...bridge, error: "Checks unavailable" });
        }
      default:
        return send(404, { error: "Unknown path" });
    }
  });
}
