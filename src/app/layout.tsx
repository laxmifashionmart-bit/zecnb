import { connection } from "next/server";
import "@fontsource-variable/manrope";
import "@fontsource/dm-mono/latin-400.css";
import "./brand.css";
import "./site.css";
import { Frame } from "@/components/frame";
export const metadata = {
  title: "ZECNB · Fund with ZEC. Trade on BNB Chain.",
  description:
    "Set a minimum purchase before funding a BNB Chain trade with ZEC.",
  icons: { icon: "/favicon.svg" },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  return (
    <html lang="en">
      <body>
        <Frame>{children}</Frame>
      </body>
    </html>
  );
}
