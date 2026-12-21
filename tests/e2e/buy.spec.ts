import { test, expect, type Page } from "@playwright/test";
import { getAddress, toHex, zeroHash } from "viem";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { USDT } from "../../src/domain/registry";
import { approve, swap, bindMarket, type Path } from "../../src/domain/market";
import { purchaseIntent } from "../../src/domain/buy";

test("simulated mainnet checkout pins a custom token through funding, approval, price refusal, purchase and reload", async ({
  page,
}) => checkout(page, false));
test("Noir-only recovery in 2.3.0 preserves proof consent and exact calls after eth_call and 4200 rejections", async ({
  page,
}) => checkout(page, true));

async function checkout(page: Page, shielded: boolean) {
  test.setTimeout(150000);
  const t = (n: number) =>
    createBase58check(sha256).encode(
      Uint8Array.of(28, 184, ...new Array(20).fill(n)),
    );
  const recipient = getAddress("0x" + "1".repeat(40)),
    target = getAddress("0x" + "2".repeat(40));
  const route: Path = { venue: "V2", path: [USDT, target], fees: [] };
  const calls: string[] = [];
  // Count attempts separately from accepted sends. A field rejection has no
  // hash and must never advance the nonce or trigger a silent second prompt.
  const attempts: unknown[] = [],
    simulations: unknown[] = [];
  function noirFields(tx: unknown) {
    return (
      tx !== null &&
      typeof tx === "object" &&
      Object.keys(tx).sort().join(",") === "data,from,to,value" &&
      "value" in tx &&
      tx.value === "0x0"
    );
  }
  await page.exposeFunction("checkSimulation", (params: unknown[]) => {
    simulations.push(params);
    if (!shielded) return "ok";
    if (
      !Array.isArray(params) ||
      params.length !== 2 ||
      params[1] !== "latest" ||
      !noirFields(params[0])
    )
      return "invalid";
    return simulations.length === 1 ? "fail" : "ok";
  });
  await page.exposeFunction("acceptFields", (params: unknown[]) => {
    attempts.push(params);
    if (!shielded) return true;
    const allowed =
      Array.isArray(params) && params.length === 1 && noirFields(params[0]);
    // Simulate the reported rejection once, even on the corrected request.
    return allowed && attempts.length > 1;
  });
  // The failed simulation consumes only the pre-simulation nonce read.
  // The next wallet review loses its nonce while saving the pending step.
  const initialNonces = shielded ? ["0x0", "0x0", "0x1"] : ["0x0", "0x1"];
  let reviews = 0;
  const shieldedProof = {
    height: 3700000,
    confirmations: 24,
    feeZat: 1000,
    withinFeeCap: true,
  };
  let requested = false,
    statusVerified = false;
  const source = "a".repeat(64);
  let releaseApproval!: () => void;
  const approvalResponse = new Promise<void>((resolve) => {
    releaseApproval = resolve;
  });
  await page.exposeFunction("testRequest", async (method: string) => {
    calls.push(method);
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_accounts" || method === "eth_requestAccounts")
      return [recipient];
    if (method === "personal_sign") return "0x" + "1".repeat(130);
    if (method === "eth_getTransactionCount")
      return (
        initialNonces.shift() ??
        (calls.includes("eth_sendTransaction") ? "0x1" : "0x0")
      );
    if (method === "eth_call") return "0x01";
    if (method === "eth_sendTransaction") {
      const sequence = calls.filter((x) => x === method).length;
      if (sequence === 1) await approvalResponse;
      return "0x" + String(sequence).repeat(64);
    }
    if (
      [
        "zcash_requestAccounts",
        "zcash_getAccounts",
        "zcash_getAddresses",
      ].includes(method)
    )
      return { transparent: t(2), shielded: "synthetic" };
    if (method === "zcash_getBalance")
      return {
        transparent: shielded ? "0" : "0.01648855",
        available: "0.00000000",
        shielded: shielded ? "0.01648855" : "0",
        total: "0.01648855",
      };
    if (method === "zcash_getMaxTransfer")
      return { maxAmount: "0.01647855", fee: "0.00001" };
    if (method === "zcash_sendTransaction") return source;
    throw Error(method);
  });
  await page.addInitScript({
    content: `let decline=true;const request=async({method,params})=>{
 if(method==="eth_call"){
   const result=await window.checkSimulation(params);
   if(result==="invalid") throw {code:-32602,message:"Unexpected Noir simulation parameters"};
   if(result==="fail") throw {code:-32000,message:"RPC simulation unavailable"};
 }
 if(method==="eth_sendTransaction" && !await window.acceptFields(params)){
   throw Object.assign(new Error('Transaction field "nonce" is not supported. Noir Wallet prepares its own nonce and fees.'),{code:4200});
 }
 if(method==="personal_sign" && decline){decline=false;throw Object.assign(new Error("User rejected"),{code:4001})}
 return window.testRequest(method)
};${shielded ? "" : "window.ethereum={request};"}window.noirwallet={isNoirWallet:true,${shielded ? 'version:"2.3.0",ethereum:{request},' : ""}zcash:{request,on(){},removeListener(){}}};`,
  });
  let previews = 0,
    preparations = 0;
  let approved = false,
    blocked = false;
  const market = {
    route,
    quote: "2000000",
    min: "1990000",
    gas: "50000000000000",
    impact: "10",
    block: "111",
  };
  const amount = "5000000000000000000";
  let reviewedSwapDeadline: bigint | undefined;
  function expectedCall(tx: ReturnType<typeof approve>) {
    const core = { from: recipient, to: tx.to, value: "0x0", data: tx.data };
    return shielded
      ? core
      : { ...core, gas: toHex(120000), gasPrice: toHex(100000000) };
  }
  function expectedSend(tx: ReturnType<typeof approve>, nonce: number) {
    const call = expectedCall(tx);
    return [
      shielded ? call : { ...call, chainId: "0x38", nonce: toHex(nonce) },
    ];
  }
  const approval = approve(recipient, route, BigInt(amount));
  const exactApproval = expectedSend(approval, 0);
  const approvalSimulation = [expectedCall(approval), "latest"];
  await page.route("**/api/**", async (r) => {
    const key = new URL(r.request().url()).pathname.slice(5);
    const send = (json: unknown) => r.fulfill({ json });
    if (key === "health") return send({ publicFunding: true, zecBuys: true });
    if (key === "asset")
      return send({
        asset: {
          chainId: 56,
          kind: "bep20",
          address: target,
          decimals: 6,
          symbol: "IRIS",
          name: "Iris",
          metadataBlock: "100",
          implementation: zeroHash,
          code: zeroHash,
          proxy: false,
        },
        allowances: [],
      });
    if (key === "balances")
      return send({ bnb: "6181450000000000", usdt: "0", block: "1" });
    if (key === "discover") return send([]);
    if (key === "price") return send(null);
    if (key === "custody-proof") {
      expect(shielded).toBe(true);
      expect(requested).toBe(false);
      expect(r.request().postDataJSON()).toEqual({ id: source });
      requested = true;
      return send({
        txid: source,
        height: shieldedProof.height,
        confirmations: shieldedProof.confirmations,
        time: Math.floor(Date.now() / 1000),
        fee: shieldedProof.feeZat,
        transparentInputs: 0,
        inputScripts: [],
        shieldedNet: -1001000,
        outputs: [
          {
            amount: 1000000,
            address: t(3),
            script: "76a914" + "03".repeat(20) + "88ac",
            spent: true,
          },
        ],
      });
    }
    if (!["pilot", "zec-buy"].includes(key)) return r.abort();
    const body = r.request().postDataJSON();
    const { auth, ticket, action, hash, offer, revoke } = body;
    expect(!!auth.terms.shielded).toBe(shielded);
    if (shielded && action === "review" && !revoke) {
      expect(statusVerified).toBe(true);
      expect(body.checkShielded).toBe(true);
    } else if (shielded && action === "status" && requested) {
      expect(body.checkShielded).toBe(true);
    } else expect(body).not.toHaveProperty("checkShielded");
    expect(auth.terms.buy.target).toBe(target);
    const order = purchaseIntent(auth.terms, amount);
    const pricing = {
      minimum: amount,
      estimate: amount,
      expires: Date.now() + 30000,
      deadline: auth.terms.issued + 3600000,
      market,
    };
    if (action === "preview") {
      if (++previews === 1) pricing.expires = Date.now() + 3000;
      return send({ pricing, dry: { test: true } });
    }
    if (action === "prepare" && ++preparations === 1)
      return r.fulfill({
        status: 503,
        json: {
          reason: "Could not verify 1Click or BNB Chain. Check again later.",
        },
      });
    if (action === "prepare")
      return send({
        pricing,
        ticket: {
          minimum: amount,
          estimate: amount,
          expires: pricing.expires,
          deadline: pricing.deadline,
          deposit: t(3),
          reference: "test",
          block: "100",
          signature: "A".repeat(88),
          binding: market.min,
        },
      });
    if (action === "recheck")
      return send({ unused: true, signature: ticket.signature, market });
    if (action === "status") {
      expect(body.source).toBe(source);
      if (shielded && !requested)
        return send({
          status: "SUCCESS",
          verified: false,
          issue: "check-shielded",
        });
      statusVerified = true;
      return send({
        status: "SUCCESS",
        verified: true,
        ...(shielded ? { shieldedProof } : {}),
        delivered: amount,
        available: amount,
        source,
        recipient,
        minimum: amount,
        destination: ["0x" + "3".repeat(64)],
        blocks: ["101"],
      });
    }
    if (action === "review") {
      if (blocked)
        return r.fulfill({ status: 409, json: { reason: "Below minimum" } });
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 90);
      if (approved && !revoke) reviewedSwapDeadline ??= deadline;
      const tx = revoke
        ? approve(recipient, route, 0n)
        : approved
          ? swap(recipient, route, order.spend, BigInt(market.min), deadline)
          : approve(recipient, route, order.spend);
      return send({
        action: revoke ? "revoke" : approved ? "swap" : "approve",
        order: bindMarket(order).id,
        route,
        quote: !revoke && ++reviews % 2 === 0 ? "1999900" : market.quote,
        min: market.min,
        deadline: String(deadline),
        gas: "120000",
        gasPrice: "100000000",
        block: "111",
        nonce: approved ? 1 : 0,
        to: tx.to,
        data: tx.data,
      });
    }
    if (action === "receipt") {
      expect(offer.nonce).toBe(approved ? 1 : 0);
      expect(hash).toBe("0x" + (approved ? "2" : "1").repeat(64));
      if (offer.action === "approve") {
        approved = true;
        return send({ success: true, gas: "5000" });
      }
      return send({
        success: true,
        gas: "5000",
        receipt: {
          version: 2,
          mode: "public-bsc",
          chain: 56,
          side: "buy",
          target,
          decimals: 6,
          code: zeroHash,
          implementation: zeroHash,
          recipient,
          spend: amount,
          floor: "1000000",
          minimum: market.min,
          quote: market.quote,
          slip: 50,
          routeFloor: market.min,
          deadline: offer.deadline,
          expiry: String(order.expiry),
          ...route,
          received: market.quote,
          purchase: hash,
          status: "completed",
          gasWei: "5000",
        },
      });
    }
    return r.abort();
  });
  const click = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).click();
  const fill = (name: string | RegExp, v: string) =>
    page.getByLabel(name).fill(v);
  await page.goto(
    "/trade?chain=56&token=" + target + (shielded ? "&source=shielded" : ""),
  );
  await click("Connect Noir");
  await click("Connect Noir mainnet");
  await expect(page.getByText("Noir connected")).toBeVisible();
  await expect(page.getByText(/Available 0.00000000/)).toHaveCount(0);
  if (!shielded) {
    await click("Connect BSC");
    await click("Browser wallet");
  } else {
    await expect(
      page.getByRole("button", { name: "Shielded", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(calls).toContain("eth_requestAccounts");
  }
  await fill("You pay · ZEC", "0.04");
  await fill("Your minimum · IRIS", "1");
  await fill("Gas limit · BNB", "0.01");
  await click("Set expiry in 2 hours");
  const review = page.getByRole("button", { name: "Review ZEC purchase" });
  await expect(
    page.getByText(
      shielded ? /Insufficient shielded ZEC/ : /Insufficient transparent ZEC/,
    ),
  ).toBeVisible();
  await expect(
    page.getByText(/Insufficient BNB for this gas limit/),
  ).toBeVisible();
  await expect(review).toBeDisabled();
  await fill("You pay · ZEC", "0.01");
  await expect(review).toBeDisabled();
  await fill("Gas limit · BNB", "0.002");
  await click("Review ZEC purchase");
  await fill(/Maximum network fee/, "0.0001");
  await fill("Minimum USDT to receive", "4");
  await page.getByRole("checkbox", { name: /I control/ }).check();
  await click(/Verify wallet/);
  await expect(page.getByText(/Signature declined/)).toBeInViewport();
  expect(previews).toBe(0);
  await click(/Verify wallet/);
  await expect(page.getByText("Protected minimum 1.99 IRIS")).toBeVisible();
  await expect(page.getByText(/Review expired/)).toBeVisible();
  await click(/Refresh estimate/);
  await expect(page.getByText(/Review expired/)).toHaveCount(0);
  expect(previews).toBe(2);
  expect(calls.filter((x) => x === "personal_sign")).toHaveLength(1);
  const pass = "synthetic-only-for-test";
  await fill(/Local recovery password/, pass);
  await click("Prepare single-use deposit");
  await expect(page.getByText(/Could not verify 1Click/)).toBeInViewport();
  expect(calls).not.toContain("zcash_sendTransaction");
  await click("Prepare single-use deposit");
  await expect(
    page.getByText(/Available for this transfer after fees · 0.01647855/),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.getByRole("checkbox", { name: /I accept/ }).check();
  await click(/Open Noir/);
  await expect(page.getByText(/Noir returned/)).toBeVisible({ timeout: 30000 });
  await page.goto("/fund");
  await fill(/Local recovery password/, pass);
  await click("Open local record");
  await click("Check provider and BSC");
  if (shielded) {
    await expect(page.getByText(/Delivery unverified/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Review next purchase step" }),
    ).toHaveCount(0);
    expect(requested).toBe(false);
    await click("Check shielded inputs");
    await expect(page.getByText(/Shielded inputs verified/)).toBeVisible();
    expect(statusVerified).toBe(false);
    await click("Check provider and BSC");
  }
  await expect(
    page.getByRole("heading", { name: "BSC delivery verified" }),
  ).toBeVisible();
  await click("Connect BSC");
  await click(shielded ? "NoirWallet · BNB Chain" : "Browser wallet");
  await click("Review next purchase step");
  expect(calls).not.toContain("eth_sendTransaction");
  await expect(page.getByText(/Estimates may move up to 5 bps/)).toBeVisible();
  await click("Approve exact USDT in wallet");
  if (shielded) {
    const alert = page.getByRole("alert").filter({ hasText: /eth_call/ });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/-32000/);
    await expect(page.getByText(/Pending or unknown/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Review next purchase step" }),
    ).toBeEnabled();
    expect(simulations).toEqual([approvalSimulation]);
    expect(attempts).toHaveLength(0);
    expect(calls).not.toContain("eth_sendTransaction");
    await click("Review next purchase step");
    await click("Approve exact USDT in wallet");
  }
  await expect(
    page.getByText(/Nonce changed. Wallet reports 1, BSC review expected 0/),
  ).toBeVisible();
  expect(calls).not.toContain("eth_sendTransaction");
  await expect(page.getByText(/Pending or unknown/)).toHaveCount(0);
  expect(attempts).toHaveLength(0);
  if (shielded) {
    await click("Review next purchase step");
    await click("Approve exact USDT in wallet");
    await expect(
      page.getByText(/Wallet rejected a transaction field\./),
    ).toBeVisible({ timeout: 25000 });
    await expect(page.getByText(/Pending or unknown/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Review next purchase step" }),
    ).toBeEnabled();
    expect(attempts).toEqual([exactApproval]);
    expect(calls).not.toContain("eth_sendTransaction");
  }
  await click("Review next purchase step");
  await click("Approve exact USDT in wallet");
  const manual = page.getByLabel(/hash.*nonce/i);
  const verify = page.getByRole("button", {
    name: "Verify finalized transaction",
  });
  const savedHash = page.getByText(/Transaction hash saved/);
  try {
    await expect(page.getByText(/Waiting for the wallet response/)).toBeVisible(
      { timeout: 25000 },
    );
    await expect(manual).toHaveCount(0);
    await expect(verify).toHaveCount(0);
  } finally {
    releaseApproval();
  }
  await expect(savedHash).toBeVisible({ timeout: 25000 });
  await expect(manual).toHaveCount(0);
  await expect(verify).toBeEnabled();
  await click("Use a replacement hash");
  await expect(verify).toBeDisabled();
  await manual.fill("0xdead");
  await expect(verify).toBeDisabled();
  await manual.fill(" 0x" + "4".repeat(64) + " ");
  await expect(verify).toBeEnabled();
  await click("Use saved hash");
  await expect(manual).toHaveCount(0);
  await click("Use a replacement hash");
  await expect(manual).toHaveValue("");
  await click("Use saved hash");
  await expect(
    page.getByRole("link", { name: /0x1111111111111111/ }),
  ).toBeVisible({ timeout: 25000 });
  const expectedApprovals = shielded
    ? [exactApproval, exactApproval]
    : [exactApproval];
  expect(attempts).toEqual(expectedApprovals);
  await click("Verify finalized transaction");
  await expect(page.getByText(/Exact allowance granted/)).toBeVisible({
    timeout: 25000,
  });
  if (shielded) {
    await click("Review allowance revocation");
    await expect(
      page.getByRole("button", { name: "Revoke USDT allowance in wallet" }),
    ).toBeVisible();
  }
  blocked = true;
  await click("Review next purchase step");
  await expect(page.getByText(/Below minimum/)).toBeVisible();
  expect(calls.filter((x) => x === "eth_sendTransaction")).toHaveLength(1);
  blocked = false;
  await click("Review next purchase step");
  await click("Buy tokens in wallet");
  await expect(
    page.getByRole("link", { name: /0x22222222222222/ }),
  ).toBeVisible({ timeout: 30000 });
  await page.goto("/fund");
  await fill(/Local recovery password/, pass);
  await click("Open local record");
  await expect(savedHash).toBeVisible();
  await expect(manual).toHaveCount(0);
  await click("Verify finalized transaction");
  await expect(page.getByText("2 IRIS received")).toBeVisible({
    timeout: 20000,
  });
  expect(reviewedSwapDeadline).toBeDefined();
  const exactSwap = swap(
    recipient,
    route,
    BigInt(amount),
    BigInt(market.min),
    reviewedSwapDeadline!,
  );
  expect(simulations).toEqual([
    ...Array.from({ length: shielded ? 4 : 2 }, () => approvalSimulation),
    [expectedCall(exactSwap), "latest"],
  ]);
  expect(attempts).toEqual([...expectedApprovals, expectedSend(exactSwap, 1)]);
  expect(calls.filter((x) => x === "eth_sendTransaction")).toHaveLength(2);
  expect(calls.filter((x) => x === "zcash_sendTransaction")).toHaveLength(1);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
}
