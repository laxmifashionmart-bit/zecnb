import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { monitor, server } from "./checks.mjs";

const now = Date.UTC(2026, 0, 1);
const clock = () => now;
const block = {
  timestamp: "0x" + (now / 1000).toString(16),
  number: "0xff",
  hash: "0x" + "1".repeat(64),
};
function providers({
  chain = "0x38",
  time = "2026-01-01 00:00:00",
  calls = [],
} = {}) {
  return async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, "error");
    if (url === "https://api.blockchair.com/zcash/stats") {
      assert.equal(options.body, undefined);
      return Response.json({
        context: { code: 200 },
        data: {
          best_block_time: time,
          best_block_hash: "1".repeat(64),
          best_block_height: 456,
        },
      });
    }
    assert.equal(url, "https://bsc-dataseed.bnbchain.org/");
    const { method, params } = JSON.parse(options.body);
    if (method !== "eth_chainId") {
      assert.equal(method, "eth_getBlockByNumber");
      assert.deepEqual(params, ["finalized", false]);
    }
    return Response.json({
      jsonrpc: "2.0",
      id: 1,
      result: method === "eth_chainId" ? chain : block,
    });
  };
}

test("concurrent requests share fixed reads and recheck after a minute", async () => {
  let t = now;
  const calls = [];
  const check = monitor(providers({ calls }), () => t);
  const [a, b] = await Promise.all([check(), check()]);
  assert.deepEqual(a, b);
  assert.equal(a.bscFinalized.status, "recent");
  assert.equal(a.zcashExplorer.status, "recent");
  assert.equal(a.bscFinalized.height, 255);
  assert.equal(a.zcashExplorer.height, 456);
  await check();
  assert.equal(calls.length, 3);
  t += 60001;
  await check();
  assert.equal(calls.length, 6);
});
test("wrong chain and future Zcash time fail independently", async () => {
  const result = await monitor(
    providers({ chain: "0x61", time: "2026-01-01 02:00:00" }),
    clock,
  )();
  assert.equal(result.bscFinalized.status, "unavailable");
  assert.equal(result.zcashExplorer.status, "stale-or-clock-skew");
});
test("old blocks are marked stale", async () => {
  const result = await monitor(providers(), () => now + 3600000)();
  assert.equal(result.bscFinalized.status, "stale-or-clock-skew");
  assert.equal(result.zcashExplorer.status, "stale-or-clock-skew");
});
test("malformed explorer response leaves BSC result intact", async () => {
  const result = await monitor(providers({ time: "bad" }), clock)();
  assert.equal(result.zcashExplorer.status, "unavailable");
  assert.equal(result.bscFinalized.status, "recent");
});
test("provider outage exposes no provider details", async () => {
  const result = await monitor(async () => {
    throw new Error("internal diagnostic");
  }, clock)();
  assert.equal(result.bscFinalized.status, "unavailable");
  assert.equal(result.zcashExplorer.status, "unavailable");
  assert.ok(!JSON.stringify(result).includes("internal diagnostic"));
});
test("health does not call providers, inputs and writes are rejected, readiness stays closed", async (t) => {
  const calls = [];
  const app = server(monitor(providers({ calls }), clock));
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const get = (path, method = "GET") =>
    fetch("http://127.0.0.1:" + app.address().port + path, { method });
  assert.equal((await get("/healthz")).status, 200);
  assert.equal((await get("/status?address=x")).status, 404);
  assert.equal((await get("/status", "POST")).status, 405);
  assert.equal((await get("/deposit")).status, 404);
  assert.equal((await get("/readyz")).status, 503);
  assert.equal(calls.length, 0);
  const report = await (await get("/status")).json();
  assert.equal(report.observations.bscFinalized.status, "recent");
  assert.equal(report.depositsEnabled, false);
  assert.equal(report.mainnetBridgeReady, false);
  assert.equal((await get("/readyz")).status, 503);
});

test("the recorded loan demo serves only approved files and never calls RPC", async (t) => {
  const app = server(() => assert.fail("unexpected provider request"));
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const url = "http://127.0.0.1:" + app.address().port + "/demo";
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url + "/secret")).status, 404);
  const run = await (await fetch(url + "/run.json")).json();
  assert.match(run.scope, /LOCAL ONLY/);
  assert.equal(run.events.length, 17);
  assert.equal(run.events.at(-1).step, "payout confirmed");
  assert.equal(run.feeZat + run.receivedZat, 300000);
  assert.equal(run.confirmations, 24);
});
