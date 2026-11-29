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
  metadataBase: new URL(siteUrl),
  alternates: { canonical: "/" },
  robots: { "max-image-preview": "large" },
  openGraph: {
    ...translations.es.meta, type: "website", locale: "es_LA",
    siteName: "Cocoteo FM", url: "/", images: [cover],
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
