import { APP_NAME } from "@documind/config/web";
import type { Metadata, Viewport } from "next";
import {
  Anek_Bangla,
  Anek_Devanagari,
  Anek_Gujarati,
  Anek_Gurmukhi,
  Anek_Kannada,
  Anek_Latin,
  Anek_Malayalam,
  Anek_Odia,
  Anek_Tamil,
  Anek_Telugu,
  Noto_Naskh_Arabic,
  Noto_Sans_Meetei_Mayek,
  Noto_Sans_Ol_Chiki,
} from "next/font/google";
import type { ReactNode } from "react";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

const anek = Anek_Latin({ subsets: ["latin"], variable: "--font-anek" });
// The other scripts are only downloaded when a page shows their letters.
const hindi = Anek_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-hindi",
  preload: false,
});
const bengali = Anek_Bangla({ subsets: ["bengali"], variable: "--font-bengali", preload: false });
const gujarati = Anek_Gujarati({
  subsets: ["gujarati"],
  variable: "--font-gujarati",
  preload: false,
});
const kannada = Anek_Kannada({ subsets: ["kannada"], variable: "--font-kannada", preload: false });
const malayalam = Anek_Malayalam({
  subsets: ["malayalam"],
  variable: "--font-malayalam",
  preload: false,
});
const odia = Anek_Odia({ subsets: ["oriya"], variable: "--font-odia", preload: false });
const punjabi = Anek_Gurmukhi({
  subsets: ["gurmukhi"],
  variable: "--font-punjabi",
  preload: false,
});
const tamil = Anek_Tamil({ subsets: ["tamil"], variable: "--font-tamil", preload: false });
const telugu = Anek_Telugu({ subsets: ["telugu"], variable: "--font-telugu", preload: false });
const arabic = Noto_Naskh_Arabic({
  subsets: ["arabic"],
  variable: "--font-arabic",
  preload: false,
});
const meetei = Noto_Sans_Meetei_Mayek({
  subsets: ["meetei-mayek"],
  variable: "--font-meetei",
  preload: false,
});
const olchiki = Noto_Sans_Ol_Chiki({
  subsets: ["ol-chiki"],
  variable: "--font-olchiki",
  preload: false,
});
const fonts = [
  anek,
  hindi,
  bengali,
  gujarati,
  kannada,
  malayalam,
  odia,
  punjabi,
  tamil,
  telugu,
  arabic,
  meetei,
  olchiki,
];

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: "Your family's paperwork, understood and remembered.",
};

export const viewport: Viewport = { themeColor: "#0d5239" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={fonts.map((font) => font.variable).join(" ")}
      suppressHydrationWarning
    >
      <head>
        {/* Runs before the first paint, so a dark page never flashes white. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
