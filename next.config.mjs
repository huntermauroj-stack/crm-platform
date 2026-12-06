/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pdfkit", "@huggingface/transformers", "onnxruntime-node", "@libsql/client", "libsql"],
  devIndicators: false,
  // Phone access comes in through "tailscale serve" at https://<pc>.<tailnet>.ts.net (src/proxy.ts checks the PIN session).
  experimental: { serverActions: { allowedOrigins: ["**.ts.net"] } },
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
