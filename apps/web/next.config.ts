import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "9000",
        pathname: "/autojj-media/**",
      },
      {
        protocol: "https",
        hostname: "*.r2.cloudflarestorage.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "pub-*.r2.dev",
        pathname: "/**",
      },
    ],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
  // Proxy /api/* to the Rust backend when RUST_API_URL is configured.
  // beforeFiles ensures rewrites take precedence over legacy src/app/api/* routes.
  async rewrites() {
    const rustApiUrl = process.env.RUST_API_URL;
    if (!rustApiUrl) return [];
    const base = rustApiUrl.replace(/\/+$/, "");
    return {
      beforeFiles: [{ source: "/api/:path*", destination: `${base}/api/:path*` }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
