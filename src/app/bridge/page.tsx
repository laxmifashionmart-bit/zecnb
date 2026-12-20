import { connection } from "next/server";
import { mainnetConfig, config } from "@/domain/bridge";
import Bridge from "./desk";
export default async function Page() {
  await connection();
  const mainnet = process.env.ZECNB_MAINNET_BRIDGE;
  if (mainnet) {
    if (process.env.ZECNB_TEST_BRIDGE)
      throw Error("Configure only one bridge network");
    return <Bridge cfg={mainnetConfig(mainnet)} />;
  }
  const input = process.env.ZECNB_TEST_BRIDGE;
  return <Bridge cfg={input ? config(input) : null} />;
}
