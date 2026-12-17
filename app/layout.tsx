import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PermitPulse Canada",
  description: "Active construction projects for building-material suppliers",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
