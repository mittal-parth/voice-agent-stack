/** Compile the TypeScript workspace packages consumed by the console. */
import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  async headers() {
    return [{
      source: "/u/:path*",
      headers: [
        { key: "Cache-Control", value: "private, no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }];
  },
  transpilePackages: ["@canopy/core", "@canopy/db", "@canopy/sarvam", "@canopy/ui"],
};

export default config;
