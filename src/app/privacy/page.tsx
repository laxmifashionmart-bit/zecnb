import { ChevronDown } from "lucide-react";
import { Visibility } from "./visibility";
import s from "./privacy.module.css";

export const metadata = {
  title: "Privacy · ZECNB",
  description:
    "Compare who sees a ZEC payment, a collateral deposit and a BNB Chain transaction before connecting NoirWallet.",
};

const details = [
  [
    "What does NoirWallet share?",
    "With your permission, the app can read account addresses and balances on this device. NoirWallet controls spending keys, Zcash proofs and payment confirmations. Only transaction details can establish which inputs funded a payment.",
  ],
  [
    "What does confidential settlement cover?",
    "The optional 1Click session moves the middle swap to a private shard. The deposit and BNB Chain payout stay public. Your receiving account signs an empty intent. ZECNB forwards a short-lived access token to 1Click for quotes and tracking. The token also permits private balance and history reads, which ZECNB never requests. Ending the local session clears it from app memory. Provider access expires separately.",
  ],
  [
    "How does a V2 loan return work?",
    "The contract stores a salted commitment, a fingerprint made with a secret random value, for each protected field. Save the encrypted loan file before reserving. Send it privately to the custodian and share its passphrase separately. Report the deposit and share its ID privately so the custodian can check it. After repayment, the custodian sends ZEC to your shielded address and shares the return ID privately. Verify receipt in NoirWallet before acknowledging it on BNB Chain. The contract cannot enforce a Zcash payout.",
  ],
  [
    "Who can see my portfolio?",
    "Checking balances shares your BNB Chain address and requested tokens with the app and its RPC services. Reading a vault also exposes the pool address to the RPC. Hiding balances only masks your screen. Completed orders are encrypted in this browser with your recovery password. Opening a saved purchase can request a fresh token balance.",
  ],
  [
    "How do gas top-ups work?",
    "You pay ZEC to a single-use 1Click deposit. The provider knows the payout account and transparent refund address. A shielded source can hide the Zcash sender, but the deposit and native BNB payout amounts are public. Checking delivery looks up the BSC transactions and account balances.",
  ],
  [
    "What stays on this device?",
    "Imports, favorites, simulation history and saved public receipts stay in browser storage. Live trade inputs stay in memory unless you save an encrypted plan. Funding recovery records are encrypted locally. Custody journals can contain payment references. Clearing site data removes browser records. Files you downloaded remain on your device.",
  ],
  [
    "What if a transfer is interrupted?",
    "Check wallet history and the original transfer status before taking another action. Use the existing transaction ID for recovery. A second payment can duplicate the first. 1Click support may need the provider reference. Refund status requires separate confirmation and timing varies.",
  ],
  [
    "What about the multisignature pool and testnet?",
    "The separate multisignature pool model links BSC positions, vault scripts and Zcash IDs publicly. Two of three external signers control the collateral. Liquidation or default can cause losses. BSC Testnet uses chain 97, public test transactions and no native ZEC. Its RPC sees balance and contract requests. This browser stores test amounts, the account and transaction details for recovery.",
  ],
];

export default function Privacy() {
  return (
    <main className={"page wrap " + s.page}>
      <div className={s.intro}>
        <h1>What becomes public?</h1>
        <p>
          Shielding can hide a Zcash address. BNB Chain transfers stay public,
          and their timing and amounts can connect the two networks.
        </p>
      </div>
      <Visibility />
      <section className={s.notes} aria-labelledby="privacy-details">
        <h2 id="privacy-details">How your data is handled</h2>
        <div>
          {details.map(([title, text]) => (
            <details key={title}>
              <summary>
                {title}
                <ChevronDown size={18} aria-hidden />
              </summary>
              <p>{text}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
