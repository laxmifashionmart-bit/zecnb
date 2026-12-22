import { bridgeRpc } from "./domain/bridge-rpc";
import { NextResponse, type NextRequest } from "next/server";
import { trialRpc } from "./domain/trial-rpc";
export function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy =
    "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://1click.chaindefuser.com/v0/auth/authenticate" +
    (["/trial", "/custody", "/portfolio"].includes(req.nextUrl.pathname)
      ? " " + trialRpc.join(" ")
      : "") +
    (req.nextUrl.pathname === "/bridge" ? " " + bridgeRpc : "") +
    (process.env.NODE_ENV === "development" ? " ws:" : "") +
    "; script-src 'self' 'nonce-" +
    nonce +
    "'" +
    (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "");
  const headers = new Headers(req.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}
export const config = { matcher: ["/((?!_next/|favicon|.*\\.).*)"] };
