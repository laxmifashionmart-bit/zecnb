"use client";
import { useWallet, Wallets } from "@/components/wallets";
import { fmt } from "@/domain/amount";
import { router } from "@/domain/registry";
export default function Portfolio() {
  const w = useWallet(),
    b = w.balances.data;
  return (
    <main className="page wrap narrow stack">
      <h1>Portfolio</h1>
      <p>Wallet-scoped balances · BNB Smart Chain · Read-only</p>
      <section className="stack box">
        <Wallets w={w} />
        {!w.evm ? (
          <p>
            Connect a BSC wallet to check finalized balances and router
            allowance.
          </p>
        ) : (
          b &&
          !w.balances.isError &&
          !w.hide && (
            <>
              <div className="split">
                <span>V2 allowance</span>
                <strong>{fmt(BigInt(b.allowance), 18, 18)} USDT</strong>
              </div>
              <code>{router}</code>
              {BigInt(b.allowance) > 0n && (
                <p>
                  Review or revoke this allowance in your wallet. Revocation
                  needs BNB for gas. Approvals are disabled here.
                </p>
              )}
            </>
          )
        )}
      </section>
      <section className="box stack">
        <h2>Positions</h2>
        <p>
          No verified fills on this device. Outside transfers have incomplete
          cost basis. Entry price and realized or unrealized P&amp;L are
          unavailable.
        </p>
        <a className="link" href="/orders">
          View local simulations →
        </a>
      </section>
    </main>
  );
}
