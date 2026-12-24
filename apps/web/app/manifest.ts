import { APP_NAME } from "@documind/config/web";
import type { MetadataRoute } from "next";

/** Lets people add the app to their phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: "Your family's paperwork, understood and remembered.",
    start_url: "/home",
    display: "standalone",
    background_color: "#f6fbf8",
    theme_color: "#0d5239",
    // "maskable" lets Android cut the icon into its own shape. The drawing stays inside the safe area.
    icons: [192, 512].flatMap((size) =>
      (["any", "maskable"] as const).map((purpose) => ({
        src: `/icon-${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose,
      })),
    ),
  };
}
