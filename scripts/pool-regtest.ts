// Local Zcash consensus exercise. Only uses a fresh, private regtest directory,
// an isolated node with networking disabled and ephemeral test-only keys.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createECDH, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { strict as assert } from "node:assert";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "viem";
import { outputProof, vaultScript, zAddress } from "../src/domain/vault";
export async function regtest(orchard = false) {
  const dir = mkdtempSync(join(tmpdir(), "zecnb-"));
  const pass = randomBytes(32).toString("hex"),
    port = 30000 + Math.floor(Math.random() * 8000);
  writeFileSync(
    join(dir, "zcash.conf"),
    [
      "regtest=1",
      "rpcport=" + port,
      "rpcuser=local",
      "rpcpassword=" + pass,
      "server=1",
      "listen=0",
      "discover=0",
      "dnsseed=0",
      "connect=0",
      "txindex=1",
      // Activate Overwinter through NU5 only for Orchard consensus tests.
      ...(orchard
        ? [
            "nuparams=5ba81b19:1",
            "nuparams=76b809bb:2",
            "nuparams=2bb40e60:3",
            "nuparams=f5b9230b:4",
            "nuparams=e9ff75a6:5",
            "nuparams=c2d6d0b4:6",
          ]
        : []),
      "allowdeprecated=getnewaddress",
      "allowdeprecated=createrawtransaction",
      "allowdeprecated=signrawtransaction",
      "i-am-aware-zcashd-will-be-replaced-by-zebrad-and-zallet-in-2025=1",
    ].join("\n") + "\n",
    { mode: 0o600 },
  );
  const proc = spawn(
    process.env.ZCASHD || "zcashd",
    ["-regtest", "-datadir=" + dir],
    {
      stdio: "ignore",
      ...(orchard ? { env: { ...process.env, HOME: dir } } : {}),
    },
  );
  const close = async () => {
    if (proc.exitCode === null && proc.pid) {
      const stop = once(proc, "exit");
      proc.kill();
      await stop;
    }
    rmSync(dir, { recursive: true, force: true });
  };
  async function rpc(method: string, ...params: unknown[]) {
    assert(proc.pid && proc.exitCode === null);
    const r = await fetch("http://127.0.0.1:" + port, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(45000),
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Basic " + Buffer.from("local:" + pass).toString("base64"),
      },
      body: JSON.stringify({ jsonrpc: "1.0", id: 1, method, params }),
    });
    const j = await r.json();
    if (j.error)
      throw Error(
        method +
          " " +
          j.error.code +
          " " +
          (method === "signrawtransaction"
            ? "signing failed"
            : j.error.message.slice(0, 150)),
      );
    return j.result;
  }
  try {
    await once(proc, "spawn");
    for (let i = 0; i < 240; i++) {
      assert(proc.exitCode === null, "zcashd exited before regtest startup");
      try {
        if ((await rpc("getblockchaininfo")).chain === "regtest") break;
      } catch {}
      await delay(300);
    }
    assert.equal((await rpc("getblockchaininfo")).chain, "regtest");
    const codec = createBase58check(sha256);
    const signers = Array.from({ length: 3 }, () => {
      const k = createECDH("secp256k1");
      k.generateKeys();
      return {
        pub: k.getPublicKey("hex", "compressed"),
        test: codec.encode(Uint8Array.of(239, ...k.getPrivateKey(), 1)),
      };
    }).sort((a, b) => (a.pub < b.pub ? -1 : 1));
    const keys = signers.map((k) => k.pub);
    const vault = vaultScript(keys);
    const multi = await rpc("createmultisig", 2, keys);
    assert.equal(multi.redeemScript, vault.script.slice(2));
    assert.equal(bytesToHex(codec.decode(multi.address).slice(2)), vault.hash);
    const recipient = await rpc("getnewaddress");
    const ret = zAddress(
      bytesToHex(codec.decode(recipient).slice(2)),
      "return",
    );
    await rpc("generate", 110);
    const find = (
      tx: { vout: Array<{ scriptPubKey: { hex: string } }> },
      hex: string,
    ) => tx.vout.findIndex((o) => o.scriptPubKey.hex === hex);
    async function deposit() {
      const funding: string = await rpc("sendtoaddress", multi.address, 0.01);
      await rpc("generate", 24);
      const tx = await rpc("getrawtransaction", funding, 1);
      const index = find(tx, "a914" + vault.hash.slice(2) + "87");
      outputProof(tx, funding, index, vault.address, 1000000n, false);
      assert((await rpc("gettxout", funding, index)).confirmations >= 24);
      console.log("REGTEST ONLY · accepted 24 confirmations", funding, index);
      async function payout() {
        const feeAddress = await rpc("getnewaddress");
        const feeId = await rpc("sendtoaddress", feeAddress, 0.0002);
        await rpc("generate", 1);
        const f = await rpc("getrawtransaction", feeId, 1);
        const feeIndex = find(
          f,
          (await rpc("validateaddress", feeAddress)).scriptPubKey,
        );
        assert(feeIndex >= 0);
        const inputs = [
          { txid: funding, vout: index },
          { txid: feeId, vout: feeIndex },
        ];
        const unsigned = await rpc("createrawtransaction", inputs, {
          [recipient]: 0.01,
        });
        const sponsor = await rpc("signrawtransaction", unsigned);
        assert(!sponsor.complete);
        const prev = [
          {
            ...inputs[0],
            scriptPubKey: tx.vout[index].scriptPubKey.hex,
            redeemScript: multi.redeemScript,
            amount: 0.01,
          },
        ];
        const first = await rpc("signrawtransaction", sponsor.hex, prev, [
          signers[0].test,
        ]);
        assert(!first.complete);
        const both = await rpc("signrawtransaction", first.hex, prev, [
          signers[1].test,
        ]);
        assert(both.complete);
        const id: string = await rpc("sendrawtransaction", both.hex);
        await rpc("generate", 24);
        outputProof(
          await rpc("getrawtransaction", id, 1),
          id,
          0,
          ret,
          1000000n,
          true,
        );
        assert.equal(await rpc("gettxout", funding, index), null);
        console.log(
          "REGTEST ONLY · one signature incomplete, two paid full ZEC with separate fee input",
          id,
        );
        return id;
      }
      return { funding, index, payout };
    }
    return {
      script: vault.hash,
      ret,
      deposit,
      close,
      rpc,
      keys,
      recipient,
      vaultAddress: multi.address as string,
      signTest: (index: number) => signers[index].test,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
