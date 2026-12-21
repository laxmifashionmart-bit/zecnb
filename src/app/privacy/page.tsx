import { ShieldCheck } from "lucide-react";
export default function Privacy() {
  return (
    <main className="page wrap narrow stack paper">
      <ShieldCheck color="var(--gold)" size={38} />
      <h1>What becomes public?</h1>
      <p>
        Timing, addresses and amounts can link Zcash and BNB Chain transfers.
        Visibility depends on which flow you use.
      </p>
      {[
        [
          "Source wallet",
          "Noir can share authorized shielded and transparent addresses and balances with this device. Your wallet controls spending keys and proofs. A shielded selection alone does not establish origin.",
        ],
        [
          "Deposit and refund",
          "The deposit and Zcash refund addresses are transparent. The funding provider can associate them with the requested amount and destination. Refund status requires separate confirmation.",
        ],
        [
          "Market and RPC reads",
          "The server and RPC see the address for balance checks and spend size for quotes. Simulation sends your contract, amount, limit and BSC account (if connected) to the RPC. Search and chart providers can see queries and contracts. They never receive Zcash details. Provider previews disclose the required USDT, refund and destination addresses.",
        ],
        [
          "Optional confidential settlement",
          "1Click handles the middle swap on a private shard. Public endpoints, timing and amounts can still link the transfers. The receiving account signs an empty intent to start an optional session. Your browser sends the access token through ZECNB for 1Click requests. It also permits private balance and history reads, which ZECNB never requests. Ending the local session clears the access token from app state. It does not revoke it at the provider.",
        ],
        [
          "Native ZEC vault",
          "The custodian holds transparent ZEC and authorizes USDT payouts. The BNB Chain contract records the borrower, amount, return address data, deposit and return IDs. Blockchair receives transaction IDs during receipt checks. This links activity on the two networks. Only the custodian can return the native ZEC.",
        ],
        [
          "Mainnet evidence",
          "The proof page compares IDs locally. Explorer links send the selected ID to the explorer when opened. The Verify page separately requests consent to send public BSC receipt data for chain checks.",
        ],
        [
          "Separate lending pool model",
          "The independent pool links BSC positions, vault scripts and Zcash transaction IDs publicly. Shielded funding can hide the sender, but the deposit and transparent payout remain public. Two of three external vault signers control ZEC. Liquidation and bad debt can cause losses.",
        ],
        [
          "BNB Smart Chain",
          "Balances, approvals, gas, recipient, token path, spend, deadline and enforced minimum can be public. A reverted purchase may still cost gas. The portfolio reads router allowances.",
        ],
        [
          "Mainnet wallet funding",
          "You may select shielded or transparent ZEC. A shielded input can hide the sending address on Zcash. The deposit and refund addresses are transparent. ZECNB and 1Click receive both wallet addresses, amount and order details. Your BSC wallet signs a message for quote access. Only Noir can authorize the ZEC payment. Buy orders also disclose the target contract and price limits to ZECNB. Each USDT allowance and token swap requires a separate BSC wallet confirmation. The encrypted recovery record stays in this browser. Exporting evidence can link both transaction histories.",
        ],
        [
          "BSC Testnet",
          "The separate testnet page uses chain 97 only. Your chosen wallet RPC sees public balance and contract requests. Pending test amounts, wallet address and transaction details stay in local browser storage for recovery. Testnet activity is public. No ZEC is sent.",
        ],
        [
          "History and export",
          "Imports, favorites and simulation records stay in this browser. Live inputs stay in memory unless you save an encrypted plan. Clearing site data removes local records. A public evidence export can link wallets and transactions. Custody journals include payment references.",
        ],
        [
          "Interrupted transfer",
          "Never send twice. Locate the source transaction in your wallet, check the original deposit status and wait for independent finality. Contact provider support with only the reference they need. No refund time is guaranteed.",
        ],
      ].map(([h, p]) => (
        <section key={h}>
          <h2>{h}</h2>
          <p>{p}</p>
        </section>
      ))}
      <a className="link" href="/demo">
        Try a wallet-free replay →
      </a>
    </main>
  );
}
