// Read-only diagnostic. No wallet, user addresses or executable quotes.
import { createECDH, createHash, randomUUID } from "node:crypto";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { publicKeyToAddress } from "viem/accounts";
import { formatUnits } from "viem";
import { api, catalog } from "../src/adapters/funding";
import {
  pilotRequest,
  pilotSnapshot,
  verifyPilotQuote,
} from "../src/adapters/pilot";
import { pilotTerms } from "../src/domain/pilot";
import { ensure } from "../src/domain/amount";

async function probe() {
  const assets = await catalog();
  const block = await pilotSnapshot();
  console.log("BSC USDT verified at finalized block", String(block));
  // 1Click requires valid addresses even in dry mode. Only send ephemeral
  // public addresses. Neither key is written to disk or used for signing.
  const zec = createECDH("secp256k1");
  const evm = createECDH("secp256k1");
  const digest = createHash("ripemd160")
    .update(sha256(Buffer.from(zec.generateKeys("hex", "compressed"), "hex")))
    .digest();
  const terms = pilotTerms.parse({
    issued: Date.now(),
    nonce: randomUUID(),
    refund: createBase58check(sha256).encode(Uint8Array.of(28, 184, ...digest)),
    recipient: publicKeyToAddress(`0x${evm.generateKeys("hex")}`),
    amount: "1000000",
    feeCap: "6000",
    floor: "1",
  });
  const request = pilotRequest(terms, assets, true);
  ensure(request.dry === true);
  const response = await api("quote", request);
  const pricing = verifyPilotQuote(response, terms, assets, true);
  console.log(
    response.timestamp,
    "Verified 1Click dry quote for 0.01 ZEC. Estimated USDT",
    formatUnits(BigInt(pricing.estimate), 18),
    "Minimum USDT",
    formatUnits(BigInt(pricing.minimum), 18),
  );
  console.log("No deposit or transfer. Settlement remains untested.");
}

probe().catch(() => {
  console.error(
    "Live read or signed quote check failed. No payment attempted.",
  );
  process.exitCode = 1;
});
