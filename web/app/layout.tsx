import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";

const description = "A real grand piano in your pocket. Play eight glowing keys, all eighty-eight, or 240 songs as falling tiles.";
// Chat apps keep a picture for as long as its address stays the same, so a new picture needs a new file name.
const picture = { url: "/share-v2.jpg", width: 1200, height: 630, type: "image/jpeg", alt: "Sonic Piano: eight ivory keys in a walnut case, with one key pressed" };
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://sonicpro.bespoketech.com.ng"),
  title: "Sonic Piano",
  description,
  icons: { apple: "/icons/apple.png" },
  appleWebApp: { capable: true, title: "Sonic Piano", statusBarStyle: "black-translucent" },
  openGraph: { title: "Sonic Piano", description, siteName: "Sonic Piano", type: "website", url: "/", images: [picture] },
  twitter: { card: "summary_large_image", title: "Sonic Piano", description, images: [picture] },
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
