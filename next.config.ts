import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen reads live data behind a password, so nothing is prerendered or cached.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
