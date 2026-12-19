"use client";
import { formatUnits, getAddress, isAddress, type Address } from "viem";
import { ensure, parse } from "../domain/amount";
import { transparent } from "../domain/zcash";
export interface Provider {
  request: (r: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (e: string, cb: () => void) => void;
  removeListener?: (e: string, cb: () => void) => void;
}
export type Choice = { name: string; provider: Provider };
// Check only local provider surfaces. No permission, account or signing requests.
export function noirCapabilities() {
  const injected = (
    window as Window & {
      noirwallet?: {
        isNoirWallet?: boolean;
        version?: unknown;
        zcash?: Provider;
        ethereum?: Provider;
        multichain?: { getTokenList?: unknown };
        bitcoin?: unknown;
        near?: unknown;
        solana?: unknown;
      };
    }
  ).noirwallet;
  if (!injected?.isNoirWallet) return null;
  return {
    version:
      typeof injected.version === "string" &&
      /^\d+\.\d+\.\d+$/.test(injected.version)
        ? injected.version
        : "unknown",
    zcash: typeof injected.zcash?.request === "function",
    evm: typeof injected.ethereum?.request === "function",
    sessions: !!injected.multichain,
    tokens: typeof injected.multichain?.getTokenList === "function",
    bitcoin: !!injected.bitcoin,
    near: !!injected.near,
    solana: !!injected.solana,
  };
}
export function noirEvm(): Choice | undefined {
  const injected = (
    window as Window & {
      noirwallet?: { isNoirWallet?: boolean; ethereum?: Provider };
    }
  ).noirwallet;
  const p = injected?.ethereum;
  if (injected?.isNoirWallet && typeof p?.request === "function")
    return { name: "NoirWallet · BNB Chain", provider: p };
}
export function discover(update: (items: Choice[]) => void) {
  const found = new Map<Provider, string>();
  const add = (provider: Provider, name: string) => {
    if (typeof provider?.request !== "function" || found.size >= 16) return;
    found.set(provider, name.slice(0, 50));
    update([...found].map(([provider, name]) => ({ name, provider })));
  };
  const noir = noirEvm();
  if (noir) add(noir.provider, noir.name);
  const on = (event: Event) => {
    const d = (event as CustomEvent).detail;
    if (typeof d?.info?.name === "string") add(d.provider, d.info.name);
  };
  window.addEventListener("eip6963:announceProvider", on);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const fallback = (window as Window & { ethereum?: Provider }).ethereum;
  if (fallback && !found.has(fallback)) add(fallback, "Browser wallet");
  return () => window.removeEventListener("eip6963:announceProvider", on);
}
export async function account(p: Provider, connect = false, bound?: Address) {
  const list = await p.request({
    method: connect ? "eth_requestAccounts" : "eth_accounts",
  });
  ensure(Array.isArray(list) && isAddress(list[0]), "Wallet disconnected");
  const a = getAddress(list[0]);
  ensure(!bound || bound === a, "Account changed");
  ensure(
    (await p.request({ method: "eth_chainId" })) === "0x38",
    "Switch to BNB Smart Chain (56)",
  );
  return a;
}
export async function connectNoir(clear: () => void) {
  const [{ WalletStore }, { NoirZcashWalletAdapter }] = await Promise.all([
    import("@rhea-finance/zcash-wallet-adapter/core"),
    import("@rhea-finance/zcash-wallet-adapter/noir-wallet"),
  ]);
  const wallet = new NoirZcashWalletAdapter({ network: "mainnet" });
  const store = new WalletStore({ storage: null });
  store.registerAdapter(wallet);
  ensure(await wallet.detect(), "Install Noir Wallet on desktop");
  await store.connect(wallet.name);
  const z = await wallet.getAddresses();
  ensure(
    wallet.chainId === "zcash:mainnet" &&
      wallet.isConnected &&
      transparent(z.transparent) &&
      z.transparent === wallet.transparentAddress,
    "Noir mainnet address unavailable",
  );
  const version = wallet.extensionVersion;
  if (version) {
    const [major, minor, patch] = version.split(".").map(Number);
    ensure(
      major > 1 || (major === 1 && (minor > 0 || (minor === 0 && patch >= 27))),
      "Update Noir to use explicit ZEC funding sources.",
    );
  }
  async function synced() {
    const b = await wallet.getBalance();
    ensure(
      b.accounts[0]?.synced !== false,
      "Noir is still syncing. Wait for Zcash sync and reconnect.",
    );
    return b;
  }
  const balance = await synced();
  for (const e of ["accountChanged", "disconnect", "chainChanged"] as const)
    wallet.on(e, clear);
  return {
    balance,
    version,
    refund: z.transparent,
    disconnect: () => store.disconnect(),
    async current() {
      const a = await wallet.getAccounts();
      ensure(
        wallet.isConnected &&
          wallet.chainId === "zcash:mainnet" &&
          a?.transparent === z.transparent &&
          a.shielded === z.shielded,
        "Noir account changed",
      );
      return synced();
    },
    async sendPilot(
      deposit: string,
      amount: bigint,
      beforePrompt: () => void,
      fundingSource: "shielded" | "transparent" = "transparent",
    ) {
      ensure(
        amount > 0n &&
          amount < 5000000n &&
          transparent(deposit) &&
          deposit !== z.transparent,
      );
      await this.current();
      beforePrompt();
      return wallet.signAndSendTransaction({
        to: deposit,
        amount: formatUnits(amount, 8),
        fundingSource,
      });
    },
    async fee(
      deposit: string,
      tier: "standard" | "fast",
      fundingSource: "shielded" | "transparent",
    ) {
      ensure(transparent(deposit));
      await this.current();
      const result = await wallet.getMaxTransfer({
        to: deposit,
        feeTier: tier,
        fundingSource,
      });
      return {
        available: parse(result.maxAmount, 8, true),
        fee: parse(result.fee, 8),
      };
    },
  };
}
export type Noir = Awaited<ReturnType<typeof connectNoir>>;
