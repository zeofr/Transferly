import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page past the landing page is per-user banking data, so Cache Components stays off.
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
