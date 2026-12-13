import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Satti — The table is yours",
  description: "A private online table for the classic Indian card game Satti."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}