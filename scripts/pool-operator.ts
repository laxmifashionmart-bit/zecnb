// Read-only operator workstation. Emits unsigned transactions only. No signing keys.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ECDH } from "node:crypto";
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodeDeployData,
  erc20Abi,
  formatUnits,
  getAddress,
  keccak256,
  type Hex,
  zeroHash,
} from "viem";
import { deployment, marketQuote } from "../src/adapters/pool-market";
import { client } from "../src/adapters/bsc";
import { poolAbi as abi } from "../src/domain/pool-abi";
import { vaultScript, outputProof, zAddress } from "../src/domain/vault";
import { ensure, parse, json, raw } from "../src/domain/amount";
import { USDT } from "../src/domain/registry";
import { compilePool } from "./pool-build";
const [cmd, ...args] = process.argv.slice(2);
const print = (v: unknown) => console.log(json(v));
async function zrpc(method: string, ...args: string[]) {
  const cli = process.env.ZECNB_ZCASH_CLI || "zcash-cli";
  const { stdout } = await promisify(execFile)(cli, [method, ...args], {
    timeout: 15000,
    maxBuffer: 6000000,
  });
  return method === "createrawtransaction" ? stdout.trim() : JSON.parse(stdout);
}
async function verifyZcash(
  id: string,
  index: string,
  to: string,
  amount: bigint,
  returning: boolean,
) {
  ensure(/^[a-f0-9]{64}$/.test(id) && /^\d+$/.test(index));
  const info = await zrpc("getblockchaininfo");
  ensure(
    info.chain === "main" &&
      info.blocks === info.headers &&
      info.verificationprogress > 0.999,
    "Sync Zcash mainnet first",
  );
  const tx = await zrpc("getrawtransaction", id, "1");
  outputProof(tx, id, Number(index), to, amount, returning);
  if (!returning) {
    const u = await zrpc("gettxout", id, index, "true");
    ensure(
      u &&
        u.confirmations >= 24 &&
        u.scriptPubKey.hex === tx.vout[Number(index)].scriptPubKey.hex,
      "Output already spent or changed",
    );
  }
}
async function main() {
  if (cmd === "reference") {
    print(await marketQuote());
    return;
  }
  if (cmd === "deploy") {
    const [cap, ...list] = args;
    const roles = list.map((a) => getAddress(a));
    ensure(
      roles.length === 6 &&
        new Set(roles).size === 6 &&
        roles.every((a) => BigInt(a) !== 0n),
    );
    const limit = parse(cap);
    ensure(limit >= 10n ** 18n && limit <= 10n ** 24n);
    const { pool } = await compilePool();
    print({
      chainId: 56,
      asset: USDT,
      limit,
      operators: roles.slice(0, 3),
      reporters: roles.slice(3),
      data: encodeDeployData({
        ...pool,
        args: [USDT, roles.slice(0, 3), roles.slice(3), limit],
      }),
    });
    return;
  }
  const pool = deployment();
  ensure(pool, "Missing address or runtime hash");
  const c = client();
  ensure((await c.getChainId()) === 56);
  const b = await c.getBlock({ blockTag: "finalized" });
  ensure(Math.abs(Date.now() / 1000 - Number(b.timestamp)) < 60, "Stale BSC");
  const opts = { address: pool.address, blockNumber: b.number };
  const code = await c.getCode(opts);
  ensure(code && keccak256(code) === pool.hash, "Pool code mismatch");
  const read = { ...opts, abi };
  ensure((await c.readContract({ ...read, functionName: "asset" })) === USDT);
  if (cmd === "status") {
    const owner = getAddress(args[0]);
    print(
      await c.readContract({
        ...read,
        functionName: "snapshot",
        args: [owner],
      }),
    );
    return;
  }
  if (cmd === "releases" || cmd === "requests") {
    const isExit = cmd === "releases";
    const start = raw(args[0], true);
    ensure(
      start <= b.number && b.number - start < 5000n,
      "Use a finalized range within the last 5000 blocks",
    );
    const events = await c.getContractEvents({
      address: pool.address,
      abi,
      eventName: isExit ? "Requested" : "VaultRequested",
      fromBlock: start,
      toBlock: b.number,
    });
    print(
      events.map((e) => ({
        block: e.blockNumber,
        id: e.transactionHash,
        args: e.args,
      })),
    );
    return;
  }
  let data: Hex,
    to = pool.address;
  if (cmd === "bind") {
    const owner = getAddress(args[0]);
    const keys = args.slice(1);
    for (const key of keys)
      ensure(
        ECDH.convertKey(key, "secp256k1", "hex", "hex", "compressed") === key,
      );
    const v = vaultScript(keys);
    print(v);
    data = encodeFunctionData({
      abi,
      functionName: "bind",
      args: [owner, v.hash],
    });
  } else if (cmd === "credit") {
    const [addr, id, index, zec] = args;
    const user = getAddress(addr),
      amount = parse(zec, 8);
    const h = await c.readContract({
      ...read,
      functionName: "vault",
      args: [user],
    });
    const dest = zAddress(h, "vault");
    await verifyZcash(id, index, dest, amount, false);
    data = encodeFunctionData({
      abi,
      functionName: "credit",
      args: [h, ("0x" + id) as Hex, Number(index), amount],
    });
  } else if (cmd === "release" || cmd === "paid" || cmd === "unsigned-return") {
    const [num, id, index] = args,
      requestId = raw(num);
    const [owner, h, amount, spent] = await c.readContract({
      ...read,
      functionName: "exits",
      args: [requestId],
    });
    ensure(amount > 0n && spent === zeroHash, "Missing or settled request");
    const dest = zAddress(h, "return");
    if (cmd === "unsigned-return") {
      // Exact deposit and a separate fee outpoint. No change goes back to a deposit script.
      const [, , , depositOwner, feeTx, feeIndex] = args;
      const beneficiary = getAddress(depositOwner);
      const linked = await c.readContract({
        ...read,
        functionName: "vault",
        args: [beneficiary],
      });
      await verifyZcash(id, index, zAddress(linked, "vault"), amount, false);
      const credited = await c.readContract({
        ...read,
        functionName: "credited",
        args: [
          keccak256(
            encodeAbiParameters(
              [{ type: "bytes32" }, { type: "uint32" }],
              [("0x" + id) as Hex, Number(index)],
            ),
          ),
        ],
      });
      ensure(
        credited &&
          /^[0-9a-f]{64}$/.test(feeTx) &&
          /^\d+$/.test(feeIndex) &&
          feeTx !== id,
      );
      const utxo = await zrpc("gettxout", feeTx, feeIndex, "true");
      ensure(
        utxo &&
          utxo.confirmations >= 1 &&
          utxo.scriptPubKey.type === "pubkeyhash",
      );
      const fee = await zrpc("getrawtransaction", feeTx, "1");
      const feeZat = fee.vout[Number(feeIndex)].valueZat;
      ensure(
        Number.isSafeInteger(feeZat) && feeZat >= 15000 && feeZat <= 50000,
        "Separate fee input required",
      );
      const inputs = [
        { txid: id, vout: Number(index) },
        { txid: feeTx, vout: Number(feeIndex) },
      ];
      const unsigned = await zrpc(
        "createrawtransaction",
        json(inputs),
        '{"' + dest + '":' + formatUnits(amount, 8) + "}",
      );
      ensure(/^[0-9a-f]+$/.test(unsigned));
      const decoded = await zrpc("decoderawtransaction", unsigned);
      ensure(
        decoded.vin.length === 2 &&
          decoded.vout.length === 1 &&
          decoded.vout[0].scriptPubKey.hex === "76a914" + h.slice(2) + "88ac" &&
          BigInt(decoded.vout[0].valueZat) === amount,
      );
      print({ requestId, inputs, destination: dest, amount, feeZat, unsigned });
      return;
    }
    if (cmd === "release") {
      print({
        block: b.number,
        requestId,
        owner,
        destination: dest,
        zec: formatUnits(amount, 8),
        amountZat: amount,
        warning:
          "Check the shared payout journal before constructing any spend. No payment sent.",
      });
      return;
    }
    await verifyZcash(id, index, dest, amount, true);
    data = encodeFunctionData({
      abi,
      functionName: "confirmExit",
      args: [requestId, ("0x" + id) as Hex, Number(index)],
    });
  } else if (cmd === "publish") {
    const q = await marketQuote();
    print(q);
    data = encodeFunctionData({
      abi,
      functionName: "publish",
      args: [BigInt(q.price), BigInt(Math.floor(q.time / 1000))],
    });
  } else if (cmd === "halt" || cmd === "resume") {
    data = encodeFunctionData({
      abi,
      functionName: "halt",
      args: [
        cmd === "halt",
        await c.readContract({ ...read, functionName: "pauseNonce" }),
      ],
    });
  } else if (cmd === "liquidate") {
    const owner = getAddress(args[0]);
    const [cost, seized, loss] = await c.readContract({
      ...read,
      functionName: "liquidation",
      args: [owner],
    });
    const max = parse(args[1]),
      min = parse(args[2], 8);
    ensure(cost <= max && seized >= min);
    const allowance = await c.readContract({
      ...opts,
      address: USDT,
      abi: erc20Abi,
      functionName: "allowance",
      args: [getAddress(process.env.ZECNB_OPERATOR!), pool.address],
    });
    print({ cost, seized, loss, max, min, allowance });
    if (allowance !== max) {
      to = USDT;
      data = encodeFunctionData({
        abi: erc20Abi,
        functionName: "approve",
        args: [pool.address, allowance ? 0n : max],
      });
    } else
      data = encodeFunctionData({
        abi,
        functionName: "liquidate",
        args: [owner, max, min, b.timestamp + 120n],
      });
  } else throw Error("Unknown operation");
  const account = getAddress(process.env.ZECNB_OPERATOR!);
  const gas = await c.estimateGas({ account, to, data });
  print({
    chainId: 56,
    from: account,
    to,
    value: 0,
    data,
    gasEstimate: gas,
    block: b.number,
  });
}
main().catch((e) => {
  console.error(e.shortMessage || e.message || "Checks failed");
  process.exitCode = 1;
});
