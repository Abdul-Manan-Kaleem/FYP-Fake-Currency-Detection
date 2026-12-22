import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Models and web runtimes are large and never change between deploys of the same file name:
  // let browsers and the CDN keep them for a day so the first scan is fast on later visits.
  async headers() {
    const cache = [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }];
    return [
      { source: '/models/:path*', headers: cache },
      { source: '/tflite/:path*', headers: cache },
      { source: '/ort/:path*', headers: cache },
    ];
  },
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
