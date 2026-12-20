import { connection } from "next/server";
import { config } from "@/domain/bridge";
import Bridge from "./desk";
export default async function Page() {
  await connection();
  const input = process.env.ZECNB_TEST_BRIDGE;
  return <Bridge cfg={input ? config(input) : null} />;
}
