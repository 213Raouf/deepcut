import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Deepcut", short_name: "Deepcut", lang: "fr", start_url: "/", display: "standalone",
    description: "Le blind test de vos playlists.",
    background_color: "#0E0E11", theme_color: "#0E0E11",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
