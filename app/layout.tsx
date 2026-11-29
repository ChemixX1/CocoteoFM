import type { Metadata } from "next";
import MediaProtection from "@/components/media-protection";
import { translations } from "@/lib/i18n";
import "./globals.css";
import { siteUrl } from "@/lib/site-url";

const cover = {
  url: "/art/hero/hero-sunset.webp",
  width: 1672,
  height: 941,
  alt: "Atardecer de la portada de Cocoteo FM",
};

export const metadata: Metadata = {
  ...translations.es.meta,
  applicationName: "Cocoteo FM",
  metadataBase: new URL(siteUrl),
  keywords: [
    "Cocoteo FM",
    "Cocoteo FM en vivo",
    "Cocoteo FM GTA 6",
    "Cocoteo FM GTA VI",
    "Radio GTA 6",
    "Radio GTA VI",
    "Radio latina GTA 6",
    "Vice City radio",
    "Leonida radio",
    "radio online música latina",
    "reggaetón GTA 6",
  ],
  authors: [{ name: "José Manuel Mejía Medina" }],
  creator: "José Manuel Mejía Medina",
  publisher: "Cocoteo FM",
  category: "music",
  alternates: { canonical: siteUrl + "/" },
  robots: {
    index: true,
    follow: true,
    "max-image-preview": "large",
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    ...translations.es.meta,
    type: "website",
    locale: "es_LA",
    alternateLocale: ["en_US"],
    siteName: "Cocoteo FM",
    url: siteUrl + "/",
    images: [cover],
  },
  twitter: { card: "summary_large_image", ...translations.es.meta, images: [cover] },
  icons: {
    icon: [
      { url: "/cocoteo-fm-morado.webp", type: "image/webp", sizes: "64x64" },
      { url: "/cocoteo-fm-morado.png", type: "image/png", sizes: "64x64" },
    ],
  },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <head>
        <link
          rel="preload"
          href="/fonts/dm-sans.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <MediaProtection />
        {children}
      </body>
    </html>
  );
}
