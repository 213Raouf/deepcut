import "@fontsource-variable/plus-jakarta-sans";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Deepcut, le blind test de vos playlists", template: "%s · Deepcut" },
  description: "Mélangez vos playlists Spotify, YouTube et Deezer, et devinez les sons de vos amis.",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Deepcut" },
};
export const viewport: Viewport = {
  themeColor: "#0E0E11",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
