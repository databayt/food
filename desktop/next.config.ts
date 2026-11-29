import path from "node:path"
import type { NextConfig } from "next"

// The UI is a static export bundled into the Tauri app (frontendDist ../out): no server, no remote origin.
//
// `@food/*` (tsconfig paths) reaches into the food repo for what must never be redefined: the
// server contract (src/lib/pos/contract.ts), the dictionaries, the money formatter. That needs
// `externalDir`, and webpack rather than turbopack: turbopack widened to the repo root also picks up
// food's own src/proxy.ts and fails the export.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  experimental: { externalDir: true },
  webpack(config) {
    // A file imported from ../src asks for "zod" from food's node_modules, which CI never installs:
    // look in desktop/node_modules first, whoever asks.
    config.resolve.modules = [path.join(__dirname, "node_modules"), ...(config.resolve.modules ?? ["node_modules"])]
    return config
  },
}

export default nextConfig
