import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import {
  createTestClient,
  http,
  publicActions,
  walletActions,
  toHex,
  encodeAbiParameters,
  keccak256,
  type Address,
  type Hex,
  erc20Abi,
} from "viem";
import { bsc } from "viem/chains";
import { strict as assert } from "node:assert";
import {
  USDT,
  router,
  CAKE,
  registry,
  abi,
  paths,
} from "../src/domain/registry";
import { client, snapshot } from "../src/adapters/bsc";
import {
  approval,
  construct,
  validate,
  type Call,
} from "../src/adapters/purchase";
import { unit, sec, token, bps, wei, zat } from "../src/domain/amount";
import { bind } from "../src/domain/order";
import { readFileSync } from "node:fs";
async function mocks() {
  const solc = (await import("solc")).default;
  const out = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: {
          "Local.sol": { content: readFileSync("tests/Local.sol", "utf8") },
        },
        settings: {
          evmVersion: "cancun",
          outputSelection: { "*": { "*": ["evm.deployedBytecode.object"] } },
        },
      }),
    ),
  );
  if (!out.contracts) throw Error(out.errors[0].formattedMessage);
  return (k: string) =>
    ("0x" + out.contracts["Local.sol"][k].evm.deployedBytecode.object) as Hex;
}
export async function local(fork?: { url: string; block: bigint }) {
  const port = 18555 + Math.floor(Math.random() * 1000);
  const url = "http://127.0.0.1:" + port;
  const proc = spawn(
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
      ...(fork
        ? [
            "--fork-url",
            fork.url,
            "--fork-block-number",
            String(fork.block),
            "--no-storage-caching",
          ]
        : []),
    ],
    { stdio: "ignore" },
  );
  try {
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      transport: http(url, { retryCount: 0, timeout: 60000 }),
      pollingInterval: 100,
    })
      .extend(publicActions)
      .extend(walletActions);
    let started = false;
    for (let i = 0; i < 180 && proc.exitCode === null; i++) {
      try {
        await c.getAutomine();
        started = true;
        break;
      } catch {
        await wait(200);
      }
    }
    assert(started && proc.exitCode === null, "Local Anvil unavailable");
    const [a, b] = await c.getAddresses();
    const chain = client(url);
    if (fork) {
      const s = await snapshot(chain, 67n * unit, undefined, fork.block);
      assert(s.routes.every((r) => r.eligible));
      console.log("BSC fork", String(s.blockNumber), "both paths verified");
    } else {
      const bytecode = await mocks();
      for (const [address, name] of [
        [USDT, "Token"],
        [CAKE, "Token"],
        [router, "Mock"],
      ] as const)
        await c.setCode({ address, bytecode: bytecode(name) });
    }
    const read = (address: Address, owner: Address) =>
      c.readContract({
        address,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [owner],
      });
    const set = async (owner: Address, amount: bigint) => {
      for (const i of [1n, 0n, 2n, 3n, 4n, 5n]) {
        const index = keccak256(
          encodeAbiParameters(
            [{ type: "address" }, { type: "uint256" }],
            [owner, i],
          ),
        );
        const old = await c.getStorageAt({ address: USDT, slot: index });
        await c.setStorageAt({
          address: USDT,
          index,
          value: toHex(amount, { size: 32 }),
        });
        if ((await read(USDT, owner)) === amount) return;
        await c.setStorageAt({
          address: USDT,
          index,
          value: old ?? toHex(0n, { size: 32 }),
        });
      }
      throw Error("Unable to seed fork storage");
    };
    await set(a, 200n * unit);
    await set(b, 50000n * unit);
    const send = async (tx: Call, success = true, gas = 700000n) => {
      const hash = await c.sendTransaction({
        account: tx.account,
        to: tx.to,
        value: tx.value,
        data: tx.data,
        gas,
        gasPrice: 3000000000n,
        chain: bsc,
      });
      await c.mine({ blocks: 1 });
      const r = await c.getTransactionReceipt({ hash });
      assert.equal(r.status, success ? "success" : "reverted");
    };
    const now = (await c.getBlock()).timestamp;
    const plan = (recipient: Address, spend = "67") =>
      bind({
        version: 1,
        mode: "simulation",
        source: "fixture",
        provider: "replay",
        chain: 56,
        recipient,
        registry,
        input: USDT,
        output: CAKE,
        depositCap: zat("0.1"),
        delivery: token(spend),
        spend: token(spend),
        floor: token("1"),
        slip: bps("50"),
        gas: wei("0.01"),
        expiry: sec(now + 3600n),
        fundBy: sec(now + 1200n),
        funding: "shielded",
      }).terms;
    const t = plan(a);
    const quote = async (i: number) => {
      const out = await c.readContract({
        address: router,
        abi,
        functionName: "getAmountsOut",
        args: [t.spend, paths[i]],
      });
      return out.at(-1)!;
    };
    const tx = construct(t, await quote(0), 0, now, sec(now));
    validate(tx, t, tx);
    await send(tx, false);
    const allowance = () =>
      c.readContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "allowance",
        args: [a, router],
      });
    await send(approval(t, 0n), false, 24000n);
    assert.equal(await allowance(), 0n);
    console.log("Insufficient gas approval reverted without granting allowance");
    await send(approval(t, 0n));
    assert.equal(await allowance(), t.spend);
    await c.call({ account: a, to: router, data: tx.data, value: 0n });
    if (fork) {
      const via = construct(t, await quote(1), 1, now, sec(now));
      validate(via, t, via);
      await c.call({ account: a, to: router, data: via.data, value: 0n });
      console.log("USDT / WBNB / CAKE exact-input simulation passed");
    }
    const before = await read(CAKE, a);
    await send(tx);
    assert((await read(CAKE, a)) - before >= tx.min);
    assert.equal(await allowance(), 0n);
    assert.equal(await read(USDT, a), 133n * unit);
    console.log("Exact approval, simulation, receipt and token deltas passed");
    await send(approval(t, 0n));
    const stale = construct(t, await quote(0), 0, now, sec(now));
    const other = plan(b, "25000");
    await send(approval(other, 0n));
    const large = await c.readContract({
      address: router,
      abi,
      functionName: "getAmountsOut",
      args: [other.spend, paths[0]],
    });
    await send(construct(other, large.at(-1)!, 0, now, sec(now)));
    assert((await quote(0)) < stale.min);
    await send(stale, false);
    const expired = construct(t, await quote(0), 0, now, sec(now));
    await c.increaseTime({ seconds: 200 });
    await c.mine({ blocks: 1 });
    await send(expired, false);
    assert.equal(await read(USDT, a), 133n * unit);
    assert.equal(await allowance(), t.spend);
    console.log(
      "Missing approval, moved pool and expired purchase reverted. USDT unchanged, allowance retained.",
    );
  } finally {
    proc.kill();
  }
}
