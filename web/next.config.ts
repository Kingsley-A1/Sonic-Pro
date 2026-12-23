import type { NextConfig } from "next";

const config: NextConfig = {
  // Sample files never change within a version folder, so a visitor downloads them once.
  async headers() {
    return [
      {
        source: "/samples/v1/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};
export default config;
