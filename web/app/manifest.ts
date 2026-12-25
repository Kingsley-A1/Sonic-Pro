import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sonic Piano",
    short_name: "Sonic Piano",
    description: "A real grand piano in your pocket. Eight glowing keys, all eighty-eight, or 240 songs as falling tiles.",
    // Identifies the app on phones that already installed it. Changing this text would install a second copy.
    id: "com.kingsley.king-sonic-pro-2026",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#04070f",
    theme_color: "#04070f",
    categories: ["music", "entertainment"],
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
