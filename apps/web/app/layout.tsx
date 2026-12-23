import { APP_NAME } from "@documind/config/web";
import type { Metadata } from "next";
import { Anek_Latin } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Anek also has Devanagari and Odia versions, which we need for Hindi and Odia later.
const anek = Anek_Latin({ subsets: ["latin"], variable: "--font-anek" });

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: "Your family's paperwork, understood and remembered.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={anek.variable}>
      <body>{children}</body>
    </html>
  );
}
