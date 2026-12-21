import { connection } from "next/server";
import "@fontsource-variable/manrope";
import "@fontsource/dm-mono/latin-400.css";
import "./brand.css";
import "./site.css";
import "./shell.css";
import { Frame } from "@/components/frame";
const title = "ZECNB · Trade and borrow with ZEC on BNB Chain";
const description =
  "Buy BNB Chain tokens with a protected minimum, borrow USDT against native ZEC or supply USDT through NoirWallet.";
const image = "https://zecnb.vercel.app/share.jpg";
export const metadata = {
  title,
  description,
  openGraph: {
    type: "website",
    siteName: "ZECNB",
    title,
    description,
    images: [
      {
        url: image,
        width: 1200,
        height: 630,
        alt: "ZECNB • Use ZEC on BNB Chain",
      },
    ],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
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
