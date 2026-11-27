import type { Metadata } from "next";
import MediaProtection from "@/components/media-protection";
import { translations } from "@/lib/i18n";
import "./globals.css";
import { siteUrl } from "@/lib/site-url";
export const metadata: Metadata = {
  ...translations.es.meta,
  metadataBase: new URL(siteUrl),
  alternates: { canonical: "/" },
  openGraph: {
    ...translations.es.meta, type: "website", locale: "es_LA",
    siteName: "Cocoteo FM", url: "/", images: [{ url: "/art/station-cover.jpg", alt: "Cocoteo FM" }],
  },
  twitter: { card: "summary", ...translations.es.meta, images: ["/art/station-cover.jpg"] },
  icons: {
    icon: { url: "/cocoteo-fm-morado.png", type: "image/png", sizes: "64x64" },
  },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>
        <MediaProtection />
        {children}
      </body>
    </html>
  );
}
