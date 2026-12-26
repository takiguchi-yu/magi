import type { Metadata } from "next";

import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL, SITE_VERSION } from "../src/site.ts";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: SITE_URL,
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "MAGI",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "ja_JP",
  },
  twitter: { card: "summary_large_image" },
  other: { version: SITE_VERSION }, // site-spec の R16
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
