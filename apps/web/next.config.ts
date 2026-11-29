/** Compile the TypeScript workspace packages consumed by the console. */
import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  transpilePackages: ["@canopy/core", "@canopy/db", "@canopy/sarvam", "@canopy/ui"],
};

export default config;
