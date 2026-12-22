"use client";
import { useRef, useState } from "react";
import { ArrowUpRight, FileJson, Search } from "lucide-react";
import { matchRecords, maxFile, normalizeId } from "./records";
import s from "./proof.module.css";

export function Matcher() {
  const [value, setValue] = useState("");
  const [matches, setMatches] = useState<ReturnType<typeof matchRecords>>([]);
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  function reset(text = "") {
    version.current++;
    setMatches([]);
    setStatus("");
    setValue(text);
  }
  function check(data: unknown) {
    const found = matchRecords(data);
    setMatches(found);
    setStatus(
      found.length === 0
        ? "No recorded ID matches this input."
        : found.length === 1
          ? "This transaction matches a recorded ID."
          : found.length + " transactions match recorded IDs.",
    );
  }
  async function load(input: HTMLInputElement) {
    const item = input.files?.[0];
    input.value = "";
    if (!item) return;
    reset();
    const current = version.current;
    if (item.size > maxFile) {
      setStatus("The file exceeds 64 KB.");
      return;
    }
    setStatus("Reading JSON…");
    try {
      const text = await item.text();
      if (current === version.current) check(JSON.parse(text));
    } catch {
      if (current === version.current)
        setStatus("Could not read this JSON file.");
    }
  }
  return (
    <section className={s.matcher} aria-labelledby="match">
      <div className={s.heading}>
        <h2 id="match">Match a transaction</h2>
        <a href="/verify">
          Verify a receipt <ArrowUpRight aria-hidden size={16} />
        </a>
      </div>
      <p id="local">
        Matching compares IDs on this device for the two earlier transparent
        runs only. It does not check current chain state or validate file
        contents. Open a match in an explorer to inspect the transaction.
      </p>
      <form
        className={s.search}
        onSubmit={(e) => {
          e.preventDefault();
          reset(value);
          if (!normalizeId(value)) {
            setStatus(
              "Enter a 64-digit hexadecimal transaction ID with or without 0x.",
            );
            return;
          }
          check(value);
        }}
      >
        <input
          type="text"
          aria-label="Zcash or BSC transaction ID"
          aria-describedby="local"
          placeholder="Zcash or BSC transaction ID"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={value}
          onChange={(e) => reset(e.target.value)}
        />
        <button type="submit" className="btn small">
          <Search size={16} aria-hidden />
          Match ID
        </button>
        <button
          type="button"
          className="btn small secondary"
          onClick={() => file.current?.click()}
        >
          <FileJson aria-hidden size={17} />
          Open JSON
        </button>
        <input
          hidden
          type="file"
          aria-label="Open evidence JSON, up to 64 KB"
          accept=".json,application/json"
          ref={file}
          onChange={(e) => void load(e.currentTarget)}
        />
      </form>
      <div className={s.message}>
        <span role="status">{status}</span>
        {(status || value) && (
          <button type="button" onClick={() => reset()}>
            Clear
          </button>
        )}
      </div>
      {matches.length > 0 && (
        <ul className={s.links}>
          {matches.map(({ run, chain, action, url, id }) => (
            <li key={id}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                <span>
                  {run === "trade" ? "Trade" : "Loan"} · {action}
                </span>
                <code>
                  {id.slice(0, 6)}…{id.slice(-6)}
                </code>
                <span>
                  {chain === "BSC" ? "BscScan" : "Blockchair"}{" "}
                  <ArrowUpRight size={15} aria-hidden />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
