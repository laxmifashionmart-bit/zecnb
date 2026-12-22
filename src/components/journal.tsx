"use client";
import { SavedReceipts } from "./trade-receipt";
import { Recovery } from "./recovery";
import { useEffect, useState } from "react";
import { history, remove, save } from "@/storage/replay";
import { replay, type RecordData, marker } from "@/replay/model";
import { Receipt } from "@/components/receipt";
export function Journal({ id }: { id?: string }) {
  const [items, I] = useState<RecordData[]>();
  useEffect(() => {
    const update = () => I(history());
    update();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);
  const list = items?.filter((x) => !id || x.id === id);
  return (
    <main className="page wrap narrow stack">
      <h1>{id ? "Local orders" : "Activity"}</h1>
      {!id && (
        <section className="box stack">
          <h2>On this device</h2>
          <a className="link" href="/fund">
            Resume encrypted mainnet funding or purchase →
          </a>
          <a className="link" href="/portfolio">
            Open encrypted history in Portfolio →
          </a>
          <div className="row">
            <a className="link" href="/verify">
              Verify receipt
            </a>
            <a className="link" href="/proof#disclose">
              Share selected transactions
            </a>
          </div>
        </section>
      )}
      {!id && <SavedReceipts />}
      <p>
        {marker}. Only this browser can see its replays. Clearing site data
        removes them.
      </p>
      {list?.map((x) => {
        const s = replay(x);
        return (
          <div className="stack" key={x.id}>
            <div className="box flex spread">
              <div>
                <h3>
                  {x.scenario} · {s.phase}
                </h3>
                <p>
                  {new Date(x.created).toLocaleString()} · Minimum {x.minimum}{" "}
                  CAKE
                </p>
              </div>
              <div className="flex">
                {!id && (
                  <a className="link" href={"/orders/" + x.id}>
                    View receipt
                  </a>
                )}
                <button
                  onClick={() => {
                    save(x);
                    location.assign("/demo");
                  }}
                >
                  Resume
                </button>
                <button
                  onClick={() => {
                    remove(x.id);
                    I(history());
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
            {id && <Receipt r={x} />}
          </div>
        );
      })}
      {list?.length === 0 && (
        <p>
          No matching local orders.{" "}
          <a className="link" href="/demo">
            Start a replay
          </a>
        </p>
      )}
      {!id && <Recovery />}
    </main>
  );
}
export default function Orders() {
  return <Journal />;
}
