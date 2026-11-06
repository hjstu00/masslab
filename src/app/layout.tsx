import type { Metadata } from "next";
import { EventLogger } from "@/components/event-logger";
import "./globals.css";

export const metadata: Metadata = {
  title: "MASSLAB",
  description: "필지 기반 공동주택 규모검토",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="antialiased"><EventLogger />{children}</body>
    </html>
  );
}
