import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "India Live Update 24/7 — The day, distilled.",
  description: "A calmer, more considered way to catch up on stories from across India and around the world.",
  applicationName: "India Live Update 24/7",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "India Live" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0c0f",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
