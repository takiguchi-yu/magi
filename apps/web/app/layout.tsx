import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "MAGI",
  description: "迷っている判断を 3 つの視点から採点し、可決か否決かを言い切る",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
