"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  Menu,
  X,
  Play,
  FlaskConical,
  ChevronDown,
  Wallet,
  Fuel,
  ChartCandlestick,
  ScrollText,
  FileCheck2,
  Calculator,
  Shield,
  BookOpen,
} from "lucide-react";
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
  const path = usePathname(),
    supply = useSearchParams().get("mode") === "supply",
    current =
      path === "/custody"
        ? "/custody?privacy=shielded" + (supply ? "&mode=supply" : "")
        : path,
    demo = path === "/demo";
  const [open, set] = useState<"mobile" | "more" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null),
    more = useRef<HTMLButtonElement>(null),
    bar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!bar.current?.contains(e.target as Node)) set(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        (open === "more" ? more : trigger).current?.focus();
        set(null);
      }
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);
  const primary = [
    ["Trade", "/trade"],
    ["Borrow", "/custody?privacy=shielded"],
    ["Earn", "/custody?privacy=shielded&mode=supply"],
    ["Portfolio", "/portfolio"],
  ] as const;
  const tools = [
    ["Fund wallet", "/fund", Wallet],
    ["Get BNB for gas", "/trade?gas=1", Fuel],
    ["Markets", "/markets", ChartCandlestick],
    ["Activity", "/orders", ScrollText],
    ["Mainnet proof", "/proof", FileCheck2],
    ["Loan calculator", "/borrow", Calculator],
    ["How it works", "/#how", BookOpen],
    ["Privacy", "/privacy", Shield],
  ] as const;
  const close = () => set(null);
  return (
    <QueryClientProvider client={client}>
      <a className="jumpLink" href="#content">
        Skip to content
      </a>
      <header className="siteHead" ref={bar}>
        <div className="bar wrap">
          <a href="/" aria-label="ZECNB home">
            <img src="/logo.svg" width="138" height="24" alt="ZECNB" />
          </a>
          <button
            ref={trigger}
            className="mobile icon navToggle"
            onClick={() => set(open === "mobile" ? null : "mobile")}
            aria-controls="main-nav"
            aria-expanded={open === "mobile"}
            aria-label="Toggle navigation"
          >
            {open === "mobile" ? <X /> : <Menu />}
          </button>
          <nav
            id="main-nav"
            className={open === "mobile" ? "open" : ""}
            aria-label="Main"
          >
            {primary.map(([name, href]) => (
              <a
                key={href}
                href={href}
                aria-current={current === href ? "page" : undefined}
                onClick={close}
              >
                {name}
              </a>
            ))}
            <div className="toolGroup">
              <button
                className="toolToggle"
                ref={more}
                aria-controls="tool-links"
                aria-expanded={open === "more"}
                onClick={() => set(open === "more" ? null : "more")}
              >
                More <ChevronDown size={14} />
              </button>
              <div
                id="tool-links"
                className={"toolLinks" + (open === "more" ? " shown" : "")}
              >
                {tools.map(([name, href, Icon]) => (
                  <a
                    key={href}
                    href={href}
                    aria-current={current === href ? "page" : undefined}
                    onClick={close}
                  >
                    <Icon size={17} />
                    {name}
                  </a>
                ))}
              </div>
            </div>
          </nav>
          <div className="right">
            {!demo && (
              <a href="/demo" className="ghost">
                <Play size={14} /> Try demo
              </a>
            )}
            {current !== "/trade" && (
              <a href="/trade" className="btn small launch">
                Open app <ArrowUpRight size={17} />
              </a>
            )}
          </div>
        </div>
      </header>
      <div id="content" tabIndex={-1} />
      {demo && (
        <div className="banner">
          <FlaskConical size={16} /> Simulation · no funds move
        </div>
      )}
      {children}
      <footer className="siteFoot">
        <div className="wrap row">
          <img width="120" height="21" alt="ZECNB" src="/logo.svg" />
          <a href="/proof">Mainnet proof</a>
          <a href="/privacy">Privacy</a>
          <a href="/testnet">Testnet</a>
          <a href="/orders">Activity</a>
          <a
            href="https://github.com/laxmifashionmart-bit/zecnb"
            rel="noreferrer"
          >
            GitHub <ArrowUpRight size={13} />
          </a>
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
