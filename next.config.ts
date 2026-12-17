import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page past the landing page is per-user banking data, so Cache Components stays off.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        // Stops other sites from framing the app and clickjacking a transfer.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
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
