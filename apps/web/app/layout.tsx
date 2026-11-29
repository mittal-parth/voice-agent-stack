/** Shared document metadata and layout for the Canopy console. */
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Canopy" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
