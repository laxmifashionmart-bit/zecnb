import { it, expect, vi, afterEach } from "vitest";
import { readTrial } from "../../src/adapters/trial-read";
import { trialRpc } from "../../src/domain/trial-rpc";

afterEach(() => vi.unstubAllGlobals());
function rpc(chain: string, failPrimary = false) {
  const endpoints: string[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    endpoints.push(String(url));
    const body = JSON.parse(String(options.body));
    const batch = Array.isArray(body) ? body : [body];
    if (failPrimary && String(url).startsWith(trialRpc[0]))
      return new Response("unavailable", { status: 503 });
    const replies = batch.map(
      ({ id, method }: { id: number; method: string }) => {
        expect(method).toBe("eth_chainId");
        return { id, result: chain, jsonrpc: "2.0" };
      },
    );
    return Response.json(Array.isArray(body) ? replies : replies[0]);
  });
  return endpoints;
}
it("uses a second public endpoint on transport failure", async () => {
  const urls = rpc("0x38", true);
  expect(await readTrial("test", async () => 42)).toBe(42);
  expect(urls.map((x) => new URL(x).origin)).toEqual(trialRpc);
});
it("never retries an identity failure against another provider", async () => {
  const urls = rpc("0x38");
  await expect(
    readTrial("test", async () => {
      throw Error("Unexpected loan bytecode");
    }),
  ).rejects.toThrow("Unexpected loan bytecode");
  expect(urls).toHaveLength(1);
});
it("refuses the wrong RPC chain before any balance reads", async () => {
  const urls = rpc("0x61");
  const task = vi.fn();
  await expect(readTrial("test", task)).rejects.toThrow("wrong network");
  expect(task).not.toHaveBeenCalled();
  expect(urls).toHaveLength(1);
});
