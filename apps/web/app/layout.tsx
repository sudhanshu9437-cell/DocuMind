import { APP_NAME } from "@documind/config/web";
import type { Metadata, Viewport } from "next";
import { Anek_Devanagari, Anek_Latin, Anek_Odia } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Hindi and Odia are only downloaded when a page shows those letters.
const anek = Anek_Latin({ subsets: ["latin"], variable: "--font-anek" });
const hindi = Anek_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-hindi",
  preload: false,
});
const odia = Anek_Odia({ subsets: ["oriya"], variable: "--font-odia", preload: false });

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: "Your family's paperwork, understood and remembered.",
};

export const viewport: Viewport = { themeColor: "#0d5239" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${anek.variable} ${hindi.variable} ${odia.variable}`}>
      <body>{children}</body>
    </html>
  );
}
