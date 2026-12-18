import { SearchTokens } from "@/components/tokens";
export default function Markets() {
  return (
    <main className="page wrap stack">
      <h1>Markets</h1>
      <p>BNB Smart Chain · Discover BSC contracts</p>
      <section className="box">
        <SearchTokens />
      </section>
    </main>
  );
}
