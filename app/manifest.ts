import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MCD · Centro de mando",
    short_name: "MCD",
    description: "Ganancias, impuestos y contabilidad de Me Cago en el Diablo",
    start_url: "/",
    display: "standalone",
    background_color: "#151515",
    theme_color: "#151515",
    lang: "es",
    icons: [
      { src: "/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
