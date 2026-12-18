"use client";
import { Funding } from "@/components/funding";
import { useWallet } from "@/components/wallets";
export default function Fund() {
  const w = useWallet();
  return <Funding w={w} />;
}
