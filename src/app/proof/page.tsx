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
          Two runs on Zcash and BNB Smart Chain using the team’s own funds. Both
          used transparent Zcash transfers.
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
