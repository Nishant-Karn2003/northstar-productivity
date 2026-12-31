import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Northstar – Plan Your Days. Build Your Future.",
    short_name: "Northstar",
    description: "Plan your future, organize your present, and keep moving toward what matters.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8f7f5",
    theme_color: "#8173d3",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
