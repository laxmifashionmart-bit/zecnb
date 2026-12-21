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
  // A source selection is only meaningful on a wallet that implements
  // fundingSource. Preserve older transparent-only connections for recovery.
  const supportsShielded =
    !!version && /^\d+\.\d+\.\d+$/.test(version) && !!z.shielded;
  let active = true;
  const invalidate = () => {
    if (!active) return;
    active = false;
    clear();
  };
  function sourceCheck(source: "transparent" | "shielded") {
    ensure(
      source === "transparent" || (source === "shielded" && supportsShielded),
      "Noir account cannot confirm shielded source support. Reconnect with NoirWallet 1.0.27 or newer.",
    );
  }
  async function checkAccount() {
    const a = await wallet.getAccounts();
    const same =
      active &&
      wallet.isConnected &&
      wallet.chainId === "zcash:mainnet" &&
      a?.transparent === z.transparent &&
      a.shielded === z.shielded &&
      wallet.extensionVersion === version;
    if (!same) invalidate();
    ensure(same, "Noir account or network changed. Reconnect to review.");
  }
  async function current() {
    await checkAccount();
    const b = await wallet.getBalance();
    await checkAccount();
    // Some releases expose aggregate balances for several authorized
    // accounts. Never rely on another account's shielded notes.
    const primary = z.accounts.filter(
      (x) =>
        x.addresses?.transparent === z.transparent &&
        x.addresses.shielded === z.shielded,
    );
    const identity = primary.length === 1 ? primary[0] : undefined;
    const matches = b.accounts.filter(
      (x) =>
        identity?.accountId &&
        x.accountId === identity.accountId &&
        (!identity.walletId || x.walletId === identity.walletId),
    );
    const selected =
      matches.length === 1
        ? matches[0]
        : z.accounts.length === 1 && b.accounts.length === 1
          ? b.accounts[0]
          : undefined;
    ensure(selected && identity, "Noir account balance could not be matched.");
    ensure(
      selected.synced !== false,
      "Noir is still syncing. Wait for Zcash sync and reconnect.",
    );
    if (selected.accountId && identity.accountId)
      ensure(
        selected.accountId === identity.accountId &&
          (!identity.walletId || selected.walletId === identity.walletId),
        "Noir account balance changed.",
      );
    const funds = selected.balance;
    return {
      ...b,
      transparent: funds.transparent,
      shielded: funds.shielded ?? "0",
    };
  }
  const balance = await current();
  for (const e of ["accountChanged", "disconnect", "chainChanged"] as const)
    wallet.on(e, invalidate);
  return {
    balance,
    version,
    supportsShielded,
    refund: z.transparent,
    disconnect: async () => {
      active = false;
      await store.disconnect();
    },
    current,
    async sendPilot(
      deposit: string,
      amount: bigint,
      beforePrompt: () => void,
      fundingSource: "shielded" | "transparent",
      reviewedFee: bigint,
    ) {
      ensure(
        amount > 0n &&
          reviewedFee > 0n &&
          amount + reviewedFee <= 5000000n &&
          transparent(deposit) &&
          deposit !== z.transparent,
      );
      sourceCheck(fundingSource);
      const latest = await current();
      ensure(
        parse(latest[fundingSource], 8, true) >= amount + reviewedFee,
        "Insufficient selected-source ZEC including fees.",
      );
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
      ensure(transparent(deposit) && deposit !== z.transparent);
      sourceCheck(fundingSource);
      await checkAccount();
      const result = await wallet.getMaxTransfer({
        to: deposit,
        feeTier: tier,
        fundingSource,
      });
      const balance = await current();
      const available = parse(result.maxAmount, 8, true),
        fee = parse(result.fee, 8);
      // A legacy provider ignoring fundingSource may quote a total across pools.
      ensure(
        available + fee <= parse(balance[fundingSource], 8, true),
        "Network fee estimate does not match the selected ZEC balance. Refresh NoirWallet.",
      );
      return { available, fee, balance };
    },
  };
}
export type Noir = Awaited<ReturnType<typeof connectNoir>>;
