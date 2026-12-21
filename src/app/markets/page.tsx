import "../trade/exchange.css";
import { SearchTokens } from "@/components/tokens";
export default function Markets() {
  return (
    <main className="page wrap stack marketExplorer">
      <div className="flex spread">
        <h1>Markets</h1>
        <span className="badge">
          <i />
          BNB Smart Chain · 56
        </span>
      </div>
      <p>Find BEP-20 tokens by name, ticker or contract address.</p>
      <section className="box">
        <SearchTokens />
      </section>
    </main>
  );
}
