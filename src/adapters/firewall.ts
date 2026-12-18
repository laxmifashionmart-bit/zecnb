import { checkRateLimit } from "@vercel/firewall";

// Use one shared counter across instances. Only the configured production
// host may receive the platform's rate-limit request, never a client Host.
export async function vercelBudget(origin = process.env.APP_ORIGIN) {
  if (process.env.NODE_ENV !== "production" || !origin) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.origin !== origin) return false;
    const result = await checkRateLimit("zecnb-api", {
      headers: { host: url.host },
      rateLimitKey: "zecnb-public-api",
      timeout: 2500,
    });
    return !result.error && result.rateLimited === false;
  } catch {
    return false;
  }
}
