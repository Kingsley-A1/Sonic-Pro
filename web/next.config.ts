import type { NextConfig } from "next";

const config: NextConfig = {
  // Copies installed from the first version open at /index.html.
  async redirects() {
    return [{ source: "/index.html", destination: "/", permanent: false }];
  },
  // Sample files never change within a version folder, so a visitor downloads them once.
  async headers() {
    return [
      {
        source: "/samples/v1/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      // Song files carry a fingerprint in their name, so a corrected song has a new address.
      { source: "/songs/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};
export default config;
