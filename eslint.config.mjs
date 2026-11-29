/** Lint rules shared by the web app and workspace packages. */
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  globalIgnores(["**/.next/**", "**/next-env.d.ts", "**/playwright-report/**", "**/test-results/**"]),
  ...nextVitals.map((config) => ({
    ...config,
    files: ["apps/web/**/*.{js,mjs,ts,tsx}"],
    settings: { ...config.settings, next: { rootDir: "apps/web/" } },
  })),
  ...nextTypescript,
]);
