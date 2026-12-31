import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

  return {
    name: "Northstar – Plan Your Days. Build Your Future.",
    short_name: "Northstar",
    description: "Plan your future, organize your present, and keep moving toward what matters.",
    start_url: `${basePath}/`,
    display: "standalone",
    background_color: "#f8f7f5",
    theme_color: "#8173d3",
    icons: [
      { src: `${basePath}/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${basePath}/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${basePath}/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
