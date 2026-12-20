"use client";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, Menu, X, Play, FlaskConical } from "lucide-react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
export function Frame({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false },
        },
      }),
  );
  const current = usePathname(),
    home = current === "/",
    demo = current === "/demo";
  const [open, set] = useState(false);
  const links = [
    ["Fund", "/fund"],
    ["Trade", "/trade"],
    ["Markets", "/markets"],
    ["Portfolio", "/portfolio"],
    ["Borrow", "/borrow"],
    ["Stake", "/stake"],
    ...(home
      ? [["How it works", "/#how"]]
      : [
          ["Orders", "/orders"],
          ["Verify", "/verify"],
        ]),
  ];
  return (
    <QueryClientProvider client={client}>
      <header>
        <div className="bar wrap">
          <a href="/" aria-label="ZECNB home">
            <img src="/logo.svg" width="148" height="25" alt="ZECNB" />
          </a>
          <nav className={open ? "open" : ""}>
            {links.map(([name, path]) => (
              <a
                key={path}
                className={current === path ? "active" : ""}
                href={path}
                onClick={() => set(false)}
              >
                {name}
              </a>
            ))}
            <a className="mobile" href="/privacy">
              Privacy
            </a>
          </nav>
          <div className="right">
            {!demo && (
              <a href="/demo" className="ghost">
                <Play size={15} /> Try demo
              </a>
            )}
            {current !== "/trade" && (
              <a href="/trade" className="btn small launch">
                Open terminal <ArrowUpRight size={17} />
              </a>
            )}
            <button
              className="mobile icon"
              onClick={() => set(!open)}
              aria-expanded={open}
              aria-label="Toggle navigation"
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {demo && (
        <div className="banner">
          <FlaskConical size={16} /> Simulation · no funds move
        </div>
      )}
      {children}
      <footer>
        <div className="wrap row">
          <img width="120" height="21" alt="ZECNB" src="/logo.svg" />
          <a href="/privacy">Privacy</a>
          <a href="/testnet">Testnet</a>
          <a href="/verify">Verify receipt</a>
          <a href="/orders">Orders</a>
        </div>
      </footer>
    </QueryClientProvider>
  );
}
export function Coin({ name }: { name: string }) {
  return (
    <svg className="coin" aria-hidden viewBox="0 0 32 32">
      <circle
        cx="16"
        cy="16"
        r="16"
        fill={
          name === "USDT"
            ? "#26a982"
            : name === "CAKE"
              ? "#37d5da"
              : name === "ZEC"
                ? "#f6b834"
                : "#f5bc10"
        }
      />
      {name === "ZEC" ? (
        <path
          fill="#151518"
          d="M14 4h4v4h5v3L14 21h9v3h-5v4h-4v-4H9v-3l9-10H9V8h5z"
        />
      ) : name === "USDT" ? (
        <g fill="white">
          <path d="M7 7h18v4h-7v14h-4V11H7Z" />
          <ellipse
            cx="16"
            cy="16"
            rx="11"
            ry="2.5"
            fill="none"
            stroke="white"
          />
        </g>
      ) : name === "CAKE" ? (
        <g stroke="#693814" strokeWidth="1.7">
          <path
            fill="#e3a36c"
            d="M10 13Q6 3 11 4Q14 4 14 12H18Q18 4 21 4Q26 3 22 13C33 17 28 28 16 28S-1 17 10 13Z"
          />
          <path
            fill="#ffd497"
            d="M5 20Q16 30 27 20Q26 27 16 27T5 20"
            stroke="none"
          />
          <path d="M12 17v3m8-3v3" strokeLinecap="round" strokeWidth="3" />
        </g>
      ) : (
        <path
          fill="#17171b"
          d="m16 3 8 8-3 3-5-5-5 5-3-3Zm0 26-8-8 3-3 5 5 5-5 3 3ZM3 16l3-3 3 3-3 3Zm10 0 3-3 3 3-3 3Zm10 0 3-3 3 3-3 3Z"
        />
      )}
    </svg>
  );
}
