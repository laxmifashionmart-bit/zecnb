import { test, expect } from "@playwright/test";
test("testnet rejects mainnet and requires a fresh connection after network changes", async ({
  page,
}) => {
  const methods: string[] = [];
  await page.exposeFunction("walletRequest", (method: string) => {
    methods.push(method);
  });
  await page.addInitScript({
    content: `
 let chain = "0x38";
 const ev = {};
 window.ethereum = {
 on: (key,fn)=>{ev[key]=fn},
 removeListener: key=>delete ev[key],
 request:async({method,params})=>{
 await window.walletRequest(method);
 if(method==="eth_chainId")return chain;
 if(method==="eth_accounts"||method==="eth_requestAccounts")return ["0x1111111111111111111111111111111111111111"];
 if(method==="wallet_switchEthereumChain"){chain=params[0].chainId;return null;}
 if(method==="eth_getBalance"||method==="eth_blockNumber")return "0x1";
 if(method==="eth_call")return "0x"+"0".repeat(64);
 throw Error("Unknown method")
 }};
 window.leaveTestnet=()=>{chain="0x38";ev.chainChanged(chain)};
 `,
  });
  await page.goto("/testnet");
  const connect = page.getByRole("button", { name: "Connect Browser wallet" });
  await expect(connect).toBeVisible();
  expect(methods).toEqual([]);
  await connect.click();
  await expect(page.getByRole("status")).toContainText(
    "Select BNB Smart Chain Testnet",
  );
  await expect(
    page.getByRole("button", { name: "Review test funding" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Switch to testnet" }).click();
  await connect.click();
  await expect(
    page.getByText("0.000000000000000001", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "2. Buy" }).click();
  await expect(page.getByLabel("Spend · tUSDC")).toBeVisible();
  await page.evaluate("window.leaveTestnet()");
  await expect(connect).toBeVisible();
  expect(methods).not.toContain("eth_sendTransaction");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("Noir on chain 97 displays empty gas balance even when a token lookup fails", async ({
  page,
}) => {
  await page.addInitScript({
    content: `
 window.noirwallet={isNoirWallet:true,ethereum:{request:async({method,params})=>{
 if(method==="eth_accounts"||method==="eth_requestAccounts")return ["0x"+"1".repeat(40)]
 if(method==="eth_chainId")return "0x61"
 if(params?.[1]!=="latest")throw Error("Unsupported block")
 if(method==="eth_getBalance")return "0x0"
 if(method==="eth_call"&&params[0].to.startsWith("0x6454"))return "0x"+"0".repeat(64)
 throw Error("Read unavailable")
 }}}
 `,
  });
  await page.goto("/testnet");
  await page.getByRole("button", { name: /Connect NoirWallet/ }).click();
  await expect(page.getByText(/This account has 0 tBNB/)).toBeVisible();
  await expect(page.getByText(/Wallet RPC could not read tCAKE/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review test funding" }),
  ).toBeDisabled();
  await expect(page.getByText("Unavailable", { exact: true })).toHaveCount(1);
  await expect(page.getByText("0", { exact: true })).toHaveCount(2);
});
