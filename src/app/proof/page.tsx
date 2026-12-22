import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Coin } from "@/components/frame";
import { Disclose } from "./disclose";
import { Matcher } from "./matcher";
import s from "./proof.module.css";

export const metadata = {
  title: "Mainnet evidence · ZECNB",
  description:
    "Review a protected CAKE purchase and a closed native ZEC collateral loan on BNB Smart Chain. Compare transaction IDs on your device.",
};

const runs = [
  {
    id: "shielded-trade",
    name: "Shielded ZEC to CAKE",
    asset: "CAKE",
    outcome: "Purchased",
    description:
      "NoirWallet funded a 1Click deposit with zero transparent inputs. The user approved the exact USDT spend on PancakeSwap V3.",
    steps: [
      ["From shielded funds", "0.0015 ZEC"],
      ["Delivered on BNB Chain", "0.92710231 USDT"],
      ["Approved and spent", "0.91 USDT"],
      ["Minimum enforced", "0.64583916 CAKE"],
      ["Received", "0.64894078 CAKE"],
    ],
    detail:
      "The purchase cleared the price limit. Approval and swap fees totaled 0.00001327445 BNB. The deposit amount and BNB Chain activity are public.",
    href: "/trade?source=shielded",
    action: "Explore shielded trading",
  },
  {
    id: "shielded-loan",
    name: "Shielded V2 loan",
    asset: "USDT",
    outcome: "Closed",
    description:
      "A lender supplied 2 USDT. A separate custodian held native ZEC in a transparent vault and returned it to a shielded receiver.",
    steps: [
      ["ZEC pledged", "0.00115101 ZEC"],
      ["Borrowed on BNB Chain", "0.25 USDT"],
      ["Repaid with interest", "0.25057534 USDT"],
      ["Returned after network fee", "0.00111501 ZEC"],
      ["Lender withdrew", "2.00038356 USDT"],
    ],
    detail:
      "The borrower confirmed receipt in NoirWallet and closed the loan on BNB Chain. Debt ended at zero. Only the receiver can confirm the private payment in their wallet.",
    href: "/custody?privacy=shielded",
    action: "Explore shielded borrowing",
  },
  {
    id: "trade",
    name: "Protected purchase",
    asset: "CAKE",
    outcome: "Purchased",
    description:
      "1Click delivered USDT on BNB Smart Chain. PancakeSwap V3 then exchanged USDT for CAKE through WBNB.",
    steps: [
      ["Native payment", "0.01 ZEC"],
      ["1Click delivery", "6.764646221631943246 USDT"],
      ["Exact approval and spend", "6.70 USDT"],
      ["Minimum output", "4.60 CAKE"],
      ["Received", "4.609373555159131046 CAKE"],
    ],
    detail:
      "The swap cleared its minimum. The router allowance ended at zero. The approval and swap cost 0.00001484375 BNB in total.",
    href: "/trade",
    action: "View trading",
  },
  {
    id: "loan",
    name: "Custodial loan",
    asset: "USDT",
    outcome: "Closed",
    description:
      "The custodian held native ZEC, authorized a payout from a 2 USDT vault and returned the collateral after repayment.",
    steps: [
      ["Transparent ZEC deposit", "0.00109101 ZEC"],
      ["Borrowed on BNB Chain", "0.25 USDT"],
      ["Principal and interest repaid", "0.250575342465753424 USDT"],
      ["Zcash return fee", "0.00002 ZEC"],
      ["Collateral returned", "0.00107101 ZEC"],
    ],
    detail:
      "The return spent the original collateral output. The same account supplied liquidity and held custody. It withdrew 2.000383561643835616 USDT and collected a 0.000191780821917808 USDT spread.",
    href: "/custody",
    action: "View the vault",
  },
] as const;
export default function Proof() {
  return (
    <main className={"page wrap " + s.page}>
      <div className={s.intro}>
        <h1>Mainnet evidence</h1>
        <p>
          The team used its own funds on Zcash and BNB Smart Chain. The first
          two results summarize the shielded tests, with amounts rounded for
          display. The earlier runs used transparent ZEC.
        </p>
        <p>
          Transaction IDs stay out of these summaries. Sharing a receipt can
          link activity across chains.
        </p>
        <a href="#disclose">
          Share selected transactions <ArrowRight size={16} aria-hidden />
        </a>
      </div>
      <div className={s.runs}>
        {runs.map((run) => (
          <section
            key={run.id}
            className={s.run}
            id={run.id}
            aria-labelledby={run.id + "-title"}
          >
            <div className={s.heading}>
              <div className={s.pair}>
                <Coin name="ZEC" />
                <ArrowRight size={16} aria-hidden />
                <Coin name={run.asset} />
              </div>
              <span className={s.outcome}>
                <CheckCircle2 aria-hidden size={16} />
                {run.outcome}
              </span>
            </div>
            <h2 id={run.id + "-title"}>{run.name}</h2>
            <p>{run.description}</p>
            <ol className={s.timeline}>
              {run.steps.map(([name, amount]) => (
                <li key={name}>
                  <span>{name}</span>
                  <strong>{amount}</strong>
                </li>
              ))}
            </ol>
            <p className={s.detail}>{run.detail}</p>
            <a href={run.href}>
              {run.action} <ArrowRight aria-hidden size={16} />
            </a>
          </section>
        ))}
      </div>
      <Matcher />
      <Disclose />
    </main>
  );
}
