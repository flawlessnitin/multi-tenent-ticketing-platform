import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next's post-compile type check cannot load TypeScript 7 - its main entry
  // exports only { version, versionMajorMinor }. Turbopack compilation is
  // unaffected. `pnpm typecheck` is the real gate and MUST run in CI.
  typescript: { ignoreBuildErrors: true },

  // Trace from the workspace root so files outside apps/web are included.
  outputFileTracingRoot: path.join(__dirname, "../../"),
};

export default nextConfig;
