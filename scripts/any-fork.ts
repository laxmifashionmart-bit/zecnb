import { browserFork } from "./browser-fork";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  createTestClient,
  http,
  publicActions,
  walletActions,
  encodeFunctionData,
  toHex,
  erc20Abi,
  parseAbi,
  type Hex,
  type Address,
  getAddress,
  encodeAbiParameters,
  keccak256,
} from "viem";
import { bsc } from "viem/chains";
import { metadata } from "../src/adapters/asset";
import { CAKE } from "../src/domain/registry";
import { client, balance } from "../src/adapters/bsc";
import {
  market,
  prepare,
  checkReview,
  storageKey,
} from "../src/adapters/engine";
import { type Intent, type Tx, policy, core } from "../src/domain/market";
import { USDT, WBNB, factory } from "../src/domain/registry";
import { unit, seconds, json } from "../src/domain/amount";
import { verifiedPosition } from "../src/domain/portfolio";
import { proof, type Proof } from "../src/domain/proof";
import { verify } from "../src/adapters/verify";
const file = "tests/Unlisted.sol";
async function compile() {
  const solc = (await import("solc")).default;
  const out = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { [file]: { content: readFileSync(file, "utf8") } },
        settings: {
          evmVersion: "cancun",
          outputSelection: { "*": { "*": ["evm.bytecode.object"] } },
        },
      }),
    ),
  );
  if (!out.contracts) throw Error(out.errors[0].formattedMessage);
  return ("0x" + out.contracts[file].Unlisted.evm.bytecode.object) as Hex;
}
const abi = parseAbi([
  "constructor(uint8,uint256)",
  "function initialize(address,address,bool,uint256)",
]);
export async function anyFork() {
  const bytecode = await compile();
  const port = 22000 + Math.floor(Math.random() * 8000),
    url = "http://127.0.0.1:" + port;
  const upstream =
    process.env.BSC_FORK_RPC_URL || "https://bsc-rpc.publicnode.com";
  const pin = process.env.BSC_FORK_BLOCK
    ? BigInt(process.env.BSC_FORK_BLOCK)
    : (await client(upstream).getBlockNumber()) - 8n;
  const anvil = spawn(
    "node_modules/.bin/anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--chain-id",
      "56",
      "--gas-price",
      "1000000000",
      "--fork-url",
      upstream,
      "--fork-block-number",
      String(pin),
      "--no-storage-caching",
      "--timeout",
      "60000",
      "--no-rate-limit",
      "--slots-in-an-epoch",
      "1",
    ],
    { stdio: "ignore" },
  );
  let ui: Awaited<ReturnType<typeof browserFork>> | undefined;
  try {
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      transport: http(url, { timeout: 100000, retryCount: 0 }),
    })
      .extend(publicActions)
      .extend(walletActions);
    const rpc = client(url);
    let ok = false;
    for (let i = 0; i < 200 && anvil.exitCode === null; i++) {
      try {
        await c.getAutomine();
        ok = true;
        break;
      } catch {
        await wait(200);
      }
    }
    assert(ok && anvil.exitCode === null && (await c.getBlockNumber()) === pin);
    console.log(
      "Isolated BSC fork",
      pin,
      "synthetic USDT only",
      new Date().toISOString(),
    );
    const [account, other] = await c.getAddresses();
    const creator = getAddress("0x" + randomBytes(20).toString("hex"));
    await c.impersonateAccount({ address: creator });
    await c.setBalance({ address: creator, value: 10n * unit });
    const tx = { chain: bsc, gas: 14000000n, gasPrice: 3000000000n };
    const mined = async (hash: Hex, success = true) => {
      await c.mine({ blocks: 2 });
      const receipt = await c.getTransactionReceipt({ hash });
      assert.equal(
        receipt.status,
        success ? "success" : "reverted",
        "Unexpected receipt " + hash,
      );
      return receipt;
    };
    const send = (call: Tx, success = true) => minedPromise(call, success);
    async function minedPromise(call: Tx, success: boolean) {
      return mined(
        await c.sendTransaction({
          ...tx,
          account: call.account,
          to: call.to,
          value: call.value,
          data: call.data,
        }),
        success,
      );
    }
    const bal = (address: Address, owner = account) =>
      c.readContract({
        abi: erc20Abi,
        address,
        functionName: "balanceOf",
        args: [owner],
      });
    async function seed(owner: Address, value: bigint, address = USDT) {
      const slot =
        address === USDT
          ? storageKey(owner)
          : keccak256(
              encodeAbiParameters(
                [{ type: "address" }, { type: "uint256" }],
                [owner, 3n],
              ),
            );
      await c.setStorageAt({
        address,
        index: slot,
        value: toHex(value, { size: 32 }),
      });
      assert.equal(await bal(address, owner), value);
    }
    await seed(account, 500n * unit);
    await seed(other, 200000n * unit);
    async function deploy(
      d: number,
      version: 2 | 3,
      restriction = 0,
      depth = 1000000n,
      quote = USDT,
    ) {
      const receipt = await mined(
        await c.deployContract({
          ...tx,
          account: creator,
          abi,
          bytecode,
          args: [d, BigInt(restriction)],
        }),
      );
      const token = getAddress(receipt.contractAddress!);
      console.log("IRIS", d, token, "V" + version, restriction, depth);
      if (!depth) return token;
      await seed(token, 2n * depth * unit, quote);
      await mined(
        await c.sendTransaction({
          ...tx,
          account: creator,
          to: token,
          data: encodeFunctionData({
            abi,
            functionName: "initialize",
            args: [version === 2 ? factory : core, quote, version === 3, depth],
          }),
        }),
      );
      return token;
    }
    let clock = Promise.resolve();
    const refresh = () =>
      (clock = clock.then(async () => {
        const now = seconds(Date.now());
        if ((await c.getBlock()).timestamp < now - 2n) {
          await c.setNextBlockTimestamp({ timestamp: now - 2n });
          await c.mine({ blocks: 3 });
        }
      }));
    const fills: Proof[] = [];
    async function trade(
      target: Address,
      side: "buy" | "sell",
      spend: bigint,
      owner = account,
      execute = true,
    ) {
      await refresh();
      const s = await market(rpc, {
        target,
        side,
        spend,
        account: owner,
        existing: true,
      });
      console.log(side, s.state, s.best?.venue, s.best?.q, s.min, s.simulation);
      assert(s.best && s.state === "eligible");
      const a = s.asset;
      const t: Intent = {
        version: 2,
        chain: 56,
        side,
        source: "wallet",
        account: owner,
        target,
        code: a.code,
        implementation: a.implementation,
        policy,
        settlement: USDT,
        decimals: a.decimals,
        spend,
        floor: s.min - 1n,
        gasCap: unit,
        slip: 50n,
        expiry: seconds(Date.now()) + 300n,
        depositCap: 0n,
      };
      const review = async () => {
        await refresh();
        return prepare(rpc, t, owner);
      };
      let plan = await review();
      const browser = execute && a.decimals !== 8 ? ui : undefined;
      if (browser) await browser.quote(t, plan);
      let approval: Hex | undefined;
      while (plan.action !== "swap") {
        checkReview(plan, await review(), plan.call);
        if (browser) Object.assign(plan, await browser.review(t, plan));
        approval = (await send(plan.call)).transactionHash;
        plan = await review();
      }
      checkReview(plan, await review(), plan.call);
      if (browser) Object.assign(plan, await browser.review(t, plan));
      if (!execute) return { plan, received: 0n };
      const out = side === "buy" ? target : USDT;
      const before = await bal(out, owner);
      const r = await send(plan.call);
      const received = (await bal(out, owner)) - before;
      assert.equal(received, plan.route.q);
      const p = proof.parse(
        JSON.parse(
          json({
            version: 2,
            mode: "public-bsc",
            chain: 56,
            side,
            target,
            decimals: a.decimals,
            code: a.code,
            implementation: a.implementation,
            recipient: owner,
            spend,
            floor: t.floor,
            minimum: plan.min,
            quote: plan.route.q,
            slip: 50,
            routeFloor: "0",
            deadline: plan.deadline,
            expiry: t.expiry,
            venue: plan.route.venue,
            path: plan.route.path,
            fees: plan.route.fees,
            received,
            purchase: r.transactionHash,
            approval,
            status: "completed",
            gasWei: r.gasUsed * r.effectiveGasPrice,
          }),
        ),
      );
      console.log(await verify(rpc, p));
      fills.push(p);
      assert(
        verifiedPosition(
          target,
          owner,
          a.decimals,
          fills,
          await bal(target, owner),
        ),
      );
      if (browser) await browser.receipt(p);
      return { plan, received, receipt: p };
    }
    if (process.env.ONLY_V3) {
      const t = await deploy(8, 3);
      const b = await trade(t, "buy", 25n * unit);
      await trade(t, "sell", b.received);
      return;
    }
    if (process.env.BROWSER_FORK === "1") {
      await balance(rpc, account);
      const block = await c.getBlock({ blockTag: "finalized" });
      await metadata(rpc, CAKE, block.number, account);
      await refresh();
      ui = await browserFork(url, account, refresh);
    }
    const first = await deploy(6, 2);
    await refresh();
    await market(rpc, {
      target: first,
      side: "buy",
      spend: 25n * unit,
      account,
    }).then((s) => console.log("Warmup", s.state, s.partial, s.routes.length));
    const buy = await trade(first, "buy", 25n * unit);
    await trade(first, "sell", buy.received);
    const second = await deploy(9, 2, 0, 100000n, WBNB);
    const b = await trade(second, "buy", 25n * unit);
    assert(b.plan.route.path.includes(WBNB));
    await trade(second, "sell", b.received);
    const third = await deploy(8, 3);
    const v = await trade(third, "buy", 25n * unit);
    assert.equal(v.plan.route.venue, "V3");
    await trade(third, "sell", v.received);
    for (const [r, depth, expected] of [
      [0, 0n, "no_route"],
      [0, 50n, "thin_liquidity"],
      [1, 100000n, "unsupported_behavior"],
      [2, 100000n, "unsupported_behavior"],
    ] as const) {
      const target = await deploy(6, 2, r, depth);
      await refresh();
      const s = await market(rpc, {
        target,
        side: "buy",
        spend: 25n * unit,
        account,
      });
      console.log(target, s.state);
      assert.equal(s.state, expected);
      if (!depth && ui) await ui.blocked(target);
    }
    const stale = await trade(first, "buy", 25n * unit, account, false);
    const whale = await trade(first, "buy", 8000n * unit, other, false);
    await send(whale.plan.call);
    const before = await bal(USDT),
      bnb = await c.getBalance({ address: account });
    const r = await send(stale.plan.call, false);
    assert.equal(await bal(USDT), before);
    assert.equal(
      bnb - (await c.getBalance({ address: account })),
      r.gasUsed * r.effectiveGasPrice,
    );
    console.log(
      "Floor reverted. USDT unchanged. Gas",
      r.gasUsed * r.effectiveGasPrice,
    );
  } finally {
    await ui?.close();
    anvil.kill("SIGKILL");
  }
}
anyFork().catch((e) => {
  console.error(
    e.name,
    (e.shortMessage ?? e.message)?.slice(0, 300),
    e.stack
      ?.split("\n")
      .filter((l: string) => l.includes("any-fork.ts"))
      .slice(-3),
  );
  process.exitCode = 1;
});
