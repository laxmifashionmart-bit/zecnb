import { afterEach, expect, it, vi } from "vitest";
import { checkRateLimit } from "@vercel/firewall";
import { vercelBudget } from "../../src/adapters/firewall";

vi.mock("@vercel/firewall", () => ({ checkRateLimit: vi.fn() }));
const check = vi.mocked(checkRateLimit);
const origin = "https://zecnb.vercel.app";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("uses the pinned production host and one shared counter", async () => {
  vi.stubEnv("NODE_ENV", "production");
  check.mockResolvedValue({ rateLimited: false });
  expect(await vercelBudget(origin)).toBe(true);
  expect(check).toHaveBeenCalledWith("zecnb-api", {
    headers: { host: "zecnb.vercel.app" },
    rateLimitKey: "zecnb-public-api",
    timeout: 2500,
  });
});

it("fails closed on missing rule, denied request, limit and timeout", async () => {
  vi.stubEnv("NODE_ENV", "production");
  check.mockResolvedValueOnce({ rateLimited: false, error: "not-found" })
    .mockResolvedValueOnce({ rateLimited: true, error: "blocked" })
    .mockResolvedValueOnce({ rateLimited: true })
    .mockRejectedValueOnce(new Error("timeout"));
  for (let i = 0; i < 4; i++) expect(await vercelBudget(origin)).toBe(false);
});

it("rejects missing or malformed origins and non-production bypass", async () => {
  expect(await vercelBudget(origin)).toBe(false);
  vi.stubEnv("NODE_ENV", "production");
  for (const value of ["", "http://localhost", origin + "/extra", "invalid"])
    expect(await vercelBudget(value)).toBe(false);
  expect(check).not.toHaveBeenCalled();
});
