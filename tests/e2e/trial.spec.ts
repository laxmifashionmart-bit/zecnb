import { test, expect } from "@playwright/test";
test("check the small mainnet loan without requesting wallet access", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "noirwallet", {
      get() {
        throw Error("Unexpected wallet access");
      },
    }),
  );
  const requests: unknown[] = [];
  await page.route("**/api/borrow", (r) =>
    r.fulfill({
      json: {
        reference: {
          time: Date.now(),
          price: 60000000000,
          venues: ["Coinbase", "Kraken"],
        },
      },
    }),
  );
  await page.route("**/api/trial-bridge", (r) => {
    requests.push(r.request().postDataJSON());
    return requests.length === 1
      ? r.fulfill({
          json: {
            incoming: "288300",
            returned: "256300",
            block: "123456",
            time: Date.now(),
          },
        })
      : r.fulfill({ status: 503, json: {} });
  });
  await page.goto("/trial");
  await expect(
    page.getByRole("button", { name: "Check route and fees" }),
  ).toBeVisible();
  const check = page.getByRole("button", { name: "Check route and fees" });
  await check.click();
  await expect(page.getByText("0.002563 native ZEC")).toBeVisible();
  await expect(page.getByText("0.002883 wrapped ZEC")).toBeVisible();
  await expect(page.getByText(/Delivery is unverified/)).toBeVisible();
  await check.click();
  await expect(page.getByText(/Stop before funding/)).toBeVisible();
  await expect(page.getByText("0.002563 native ZEC")).toHaveCount(0);
  expect(requests).toEqual([{ action: "check" }, { action: "check" }]);
  await page.getByLabel("Lender address").fill("0x" + "1".repeat(40));
  await page.getByLabel("Borrower address").fill("0x" + "2".repeat(40));
  await expect(
    page.getByRole("button", { name: "Connect NoirWallet" }),
  ).toBeEnabled();
});
test("trial isolates public reads from Noir permissions and refuses wrong-chain results", async ({
  page,
  request,
}) => {
  const primary = "https://bsc-dataseed.bnbchain.org";
  const csp = (await request.get("/trial")).headers()[
    "content-security-policy"
  ];
  expect(csp).toContain(primary);
  expect(
    (await request.get("/borrow")).headers()["content-security-policy"],
  ).not.toContain(primary);
  const methods: string[] = [];
  await page.exposeFunction("noirTestRpc", ({ method }: { method: string }) => {
    methods.push(method);
    if (method === "eth_requestAccounts" || method === "eth_accounts")
      return ["0x" + "1".repeat(40)];
    if (method === "eth_chainId") return "0x38";
    throw Error("Noir provider does not implement " + method);
  });
  await page.addInitScript({
    content:
      "window.noirwallet={isNoirWallet:true,ethereum:{request:window.noirTestRpc}}",
  });
  let reads = 0;
  await page.route(primary + "/**", async (r) => {
    reads++;
    const payload = r.request().postDataJSON();
    const req = Array.isArray(payload) ? payload[0] : payload;
    expect(req.method).toBe("eth_chainId");
    const resp = { id: req.id, jsonrpc: "2.0", result: "0x61" };
    await r.fulfill({
      json: Array.isArray(payload) ? [resp] : resp,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.route("https://bsc-rpc.publicnode.com/**", (r) => r.abort());
  await page.goto("/trial");
  await expect(
    page.getByRole("button", { name: "Check route and fees" }),
  ).toBeVisible();
  await page.getByLabel("Lender address").fill("0x" + "1".repeat(40));
  await page.getByLabel("Borrower address").fill("0x" + "2".repeat(40));
  await page
    .getByRole("button", { name: "Check lender without wallet" })
    .click();
  await expect(page.getByText(/RPC returned the wrong network/)).toBeVisible();
  expect(reads).toBe(1);
  await page
    .getByRole("button", { name: "Check borrower without wallet" })
    .click();
  await expect.poll(() => reads).toBe(2);
  await expect(page.getByText(/RPC returned the wrong network/)).toBeVisible();
  await expect(page.locator(".trialSnapshot")).toHaveCount(0);
  expect(methods).toEqual([]);
  await page.getByRole("button", { name: "Connect NoirWallet" }).click();
  await expect.poll(() => reads).toBe(3);
  await expect(page.getByText(/RPC returned the wrong network/)).toBeVisible();
  expect(methods).toEqual([
    "eth_requestAccounts",
    "eth_chainId",
    "eth_accounts",
    "eth_chainId",
  ]);
  await expect(
    page.getByRole("button", { name: "Review deploy loan" }),
  ).toHaveCount(0);
});
test("tracks a Zcash connector deposit without wallet access", async ({
  page,
}) => {
  const calls: unknown[] = [];
  const id = "a".repeat(64);
  await page.addInitScript(() =>
    Object.defineProperty(window, "noirwallet", {
      get() {
        throw Error("unexpected wallet access");
      },
    }),
  );
  await page.route("**/api/trial-bridge", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        status:
          "Zcash → NEAR · Initialised · BSC delivery unconfirmed. Do not resend",
      },
    });
  });
  await page.goto("/trial");
  await page.getByRole("link", { name: "Track existing transfer" }).click();
  await expect(page).toHaveURL(/#bridge-status$/);
  await expect(
    page.getByRole("button", { name: "Check route and fees" }),
  ).toBeVisible();
  const field = page.getByLabel("Bridge transaction ID");
  const btn = page.getByRole("button", {
    name: "Check bridge status",
    exact: true,
  });
  await field.fill("invalid");
  await btn.click();
  await expect(page.getByText(/Enter a 64-digit/)).toBeVisible();
  await field.fill(id);
  await btn.click();
  await expect(page.getByText(/BSC delivery unconfirmed/)).toBeVisible();
  expect(calls).toEqual([{ action: "status", id }]);
  await field.fill("");
  await expect(page.getByText(/BSC delivery unconfirmed/)).toHaveCount(0);
});
