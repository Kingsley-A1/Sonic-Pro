import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";

const description = "A real grand piano in your pocket. Play eight glowing keys, all eighty-eight, or 240 songs as falling tiles.";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://sonicpro.vercel.app"),
  title: "Sonic Piano",
  description,
  icons: { apple: "/icons/apple.png" },
  appleWebApp: { capable: true, title: "Sonic Piano", statusBarStyle: "black-translucent" },
  openGraph: { title: "Sonic Piano", description, type: "website", url: "/", images: [{ url: "/share.jpg", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: "Sonic Piano", description, images: ["/share.jpg"] },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#04070f",
};

// Runs before the first paint, so a saved room never flashes the wrong colours.
const restoreRoom = `try{var r=localStorage.getItem("sonic-piano:room");if(r)document.documentElement.dataset.room=r}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-room="starlight" suppressHydrationWarning>
      <head>
        {/* The first sound starts downloading with the page instead of after its code, but gives way to that code. */}
        <link rel="preload" href="/samples/v1/starter.mp3" as="fetch" crossOrigin="anonymous" fetchPriority="low" />
        <link rel="preload" href="/samples/v1/manifest.json" as="fetch" crossOrigin="anonymous" />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: restoreRoom }} />
        {children}
      </body>
    </html>
  );
}
