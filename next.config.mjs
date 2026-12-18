const config = {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 3 },
  serverExternalPackages: ["@defuse-protocol/one-click-sdk-typescript"],
  logging: { incomingRequests: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries({
          "Referrer-Policy": "no-referrer",
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
          "Strict-Transport-Security": "max-age=31536000",
          "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        }).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};
export default config;
