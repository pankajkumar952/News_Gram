import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "India Live Update 24/7",
    short_name: "India Live",
    description: "A calmer, more considered way to catch up on stories from across India and the world.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0c0f",
    theme_color: "#0b0c0f",
    orientation: "portrait-primary",
  };
}
