"use client";

import { useRef, useState } from "react";
import { Download, FileJson, Plus } from "lucide-react";
import {
  distinct,
  keyOf,
  limit,
  readReferences,
  reference,
  selectedJson,
  type Network,
  type Reference,
} from "./disclosure";
import { maxFile } from "./records";
import s from "./disclose.module.css";

export function Disclose() {
  const [items, setItems] = useState<Reference[]>([]);
  const [chosen, setChosen] = useState(new Set<string>());
  const [chain, setChain] = useState<Network>("BSC");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const preview = selectedJson(items, chosen);
  function clear() {
    ++generation.current;
    setItems([]);
    setChosen(new Set());
    setValue("");
    setBusy(false);
    setStatus("");
  }
  function append(list: Reference[]) {
    const merged = distinct([...items, ...list]);
    const added = merged.length - items.length;
    setItems(merged);
    setChosen(new Set());
    setValue("");
    setStatus(
      added === 0
        ? "These IDs are already in the list."
        : added === 1
          ? "Added one transaction."
          : "Added " + added + " transactions.",
    );
  }
  async function read(picker: HTMLInputElement) {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    const active = ++generation.current;
    setChosen(new Set());
    if (file.size > maxFile) {
      setStatus("File exceeds 64 KB.");
      return;
    }
    setBusy(true);
    setStatus("Reading locally…");
    try {
      const contents = await file.text();
      if (active === generation.current) append(readReferences(contents));
    } catch {
      if (active === generation.current)
        setStatus(
          "Could not read the references. Choose a ZECNB mainnet receipt or custody journal with up to " +
            limit +
            " IDs.",
        );
    } finally {
      if (active === generation.current) setBusy(false);
    }
  }
  function download() {
    if (!preview || busy) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([preview], { type: "application/json" }),
    );
    a.download = "zecnb-selected-transactions.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section id="disclose" className={s.panel} aria-labelledby="share-title">
      <div className={s.top}>
        <h2 id="share-title">Share selected transactions</h2>
        {(items.length > 0 || value || status) && (
          <button type="button" onClick={clear}>
            Clear all
          </button>
        )}
      </div>
      <p>
        Open a ZECNB receipt or custody journal up to 64 KB, or enter a
        transaction ID. Files stay on this device. Public IDs can link wallets
        and activity across chains.
      </p>
      <form
        className={s.entry}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          try {
            append([reference(chain, value)]);
          } catch {
            setStatus(
              items.length >= limit
                ? "The list holds up to " + limit + " IDs."
                : "Enter a transaction ID of 64 hexadecimal digits.",
            );
          }
        }}
      >
        <button
          type="button"
          className="btn small secondary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <FileJson size={16} aria-hidden />
          Read file
        </button>
        <input
          type="file"
          hidden
          ref={input}
          disabled={busy}
          accept="application/json,.json"
          aria-label="Open private receipt or custody journal"
          onChange={(e) => void read(e.currentTarget)}
        />
        <span>or</span>
        <select
          aria-label="Transaction network"
          disabled={busy}
          value={chain}
          onChange={(e) => setChain(e.target.value as Network)}
        >
          <option value="BSC">BSC</option>
          <option value="Zcash">Zcash</option>
        </select>
        <input
          type="text"
          disabled={busy}
          aria-label="Transaction ID to add"
          value={value}
          placeholder="Transaction ID"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => {
            setValue(e.target.value);
            setStatus("");
          }}
        />
        <button
          type="submit"
          className="btn small secondary"
          disabled={busy || !value.trim()}
        >
          <Plus size={16} aria-hidden />
          Add ID
        </button>
      </form>
      <div role="status" className={s.status}>
        {status}
      </div>
      {items.length > 0 && (
        <>
          <div className={s.columns}>
            <fieldset disabled={busy}>
              <legend>
                Choose IDs · {chosen.size} of {items.length}
              </legend>
              <div className={s.choices}>
                {items.map((item) => {
                  const key = keyOf(item);
                  return (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={chosen.has(key)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(key);
                          else next.delete(key);
                          setChosen(next);
                          setStatus("");
                        }}
                      />
                      <span>
                        {item.chain} · {item.label}
                        <code>{item.id}</code>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className={s.summary}>
              <h3>JSON preview</h3>
              {preview ? (
                <pre tabIndex={0}>{preview}</pre>
              ) : (
                <p>
                  Only the networks and IDs you select appear here. Labels come
                  from the file type and are unverified.
                </p>
              )}
              <button
                type="button"
                className="btn small"
                disabled={!preview || busy}
                onClick={download}
              >
                <Download size={16} aria-hidden />
                Download selected IDs
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
