// Exercise actual NU5 native transfers with a disposable local zcashd wallet.
// Only regtest funds are used. Public receipt checks and in-wallet note
// verification are separate. This script does not call a browser wallet.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { regtest } from "./pool-regtest";
import { verifyNative, type NativeReceipt } from "../src/domain/custody";
import {
  verifyShieldedDeposit,
  verifyShieldedReturn,
} from "../src/adapters/zcash-receipt";
import { zAddress } from "../src/domain/vault";

async function run() {
  const z = await regtest(true),
    rpc = z.rpc;
  async function mined(operation: string) {
    for (let i = 0; i < 240; i++) {
      const [r] = await rpc("z_getoperationresult", [operation]);
      if (r) {
        assert.equal(r.status, "success", r.error?.message);
        await rpc("generate", 24);
        const tx = await rpc("getrawtransaction", r.result.txid, 1);
        assert.equal(tx.txid, r.result.txid);
        assert(tx.confirmations >= 24);
        return tx;
      }
      await wait(500);
    }
    throw Error("Timed out waiting for zcashd");
  }
  try {
    const info = await rpc("getblockchaininfo");
    assert.equal(info.chain, "regtest");
    assert.equal(info.upgrades.c2d6d0b4.status, "active");
    const a = await rpc("z_getnewaccount");
    const ua = (await rpc("z_getaddressforaccount", a.account, ["orchard"]))
      .address;
    assert(ua.startsWith("uregtest1"));
    const vault = await rpc("getnewaddress");
    const shield = await rpc("z_shieldcoinbase", "*", ua, null, 1);
    await mined(shield.opid);
    const gross = 109101;
    const d = await mined(
      await rpc(
        "z_sendmany",
        ua,
        [{ address: vault, amount: gross / 1e8 }],
        1,
        null,
        "AllowRevealedRecipients",
      ),
    );
    assert.equal(d.vin.length, 0);
    assert.equal(d.vout.length, 1);
    assert.equal(d.vout[0].valueZat, gross);
    assert.equal(d.vjoinsplit.length, 0);
    assert.equal(d.valueBalanceZat, 0);
    const script = d.vout[0].scriptPubKey.hex;
    assert.equal(script, (await rpc("validateaddress", vault)).scriptPubKey);
    assert.match(script, /^76a914[a-f0-9]{40}88ac$/);
    // The app accepts mainnet addresses only. Preserve the exact script hash.
    const key = ("0x" + script.slice(6, -4)) as `0x${string}`;
    const receipt: NativeReceipt = {
      txid: d.txid,
      height: d.height,
      confirmations: d.confirmations,
      time: d.blocktime,
      fee: d.orchard.valueBalanceZat - gross,
      transparentInputs: d.vin.length,
      shieldedNet: -d.orchard.valueBalanceZat,
      inputScripts: [],
      outputs: [
        {
          amount: gross,
          address: zAddress(key, "return"),
          spent: !(await rpc("gettxout", d.txid, 0)),
          script,
        },
      ],
    };
    assert.equal(receipt.fee, 15000);
    verifyShieldedDeposit(receipt);
    verifyNative(
      receipt,
      ("0x" + d.txid) as `0x${string}`,
      key,
      gross,
      BigInt(d.blocktime),
      false,
      true,
    );
    // One transparent action plus two Orchard actions at ZIP 317's 5000 zat rate.
    const fee = 15000;
    const memo = "Collateral return";
    const p = await mined(
      await rpc(
        "z_sendmany",
        vault,
        [
          {
            address: ua,
            amount: (gross - fee) / 1e8,
            memo: Buffer.from(memo).toString("hex"),
          },
        ],
        1,
        fee / 1e8,
        "AllowRevealedSenders",
      ),
    );
    assert.equal(p.vin.length, 1);
    assert.equal(p.vin[0].txid, d.txid);
    assert.equal(p.vin[0].vout, 0);
    assert.equal(p.vout.length, 0);
    assert.equal(p.vjoinsplit.length, 0);
    assert.equal(p.valueBalanceZat, 0);
    const paid: NativeReceipt = {
      txid: p.txid,
      height: p.height,
      confirmations: p.confirmations,
      time: p.blocktime,
      fee: gross + p.orchard.valueBalanceZat,
      transparentInputs: p.vin.length,
      shieldedNet: -p.orchard.valueBalanceZat,
      inputScripts: [script],
      outputs: [],
    };
    assert.equal(paid.fee, fee);
    verifyShieldedReturn(
      paid,
      ("0x" + p.txid) as `0x${string}`,
      key,
      gross,
      BigInt(d.blocktime),
    );
    const view = await rpc("z_viewtransaction", p.txid);
    assert.equal(view.outputs.length, 1);
    assert.equal(view.outputs[0].address, ua);
    assert.equal(view.outputs[0].valueZat, gross - fee);
    assert.equal(view.outputs[0].memoStr, memo);
    assert.equal(await rpc("gettxout", d.txid, 0), null);
    console.log(
      "PASS. Isolated Orchard deposit and return with recipient wallet inspection.",
      {
        gross,
        depositFee: receipt.fee,
        returnFee: paid.fee,
        returned: paid.shieldedNet,
      },
    );
  } finally {
    await z.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
