import type { Metadata } from "next";
import MediaProtection from "@/components/media-protection";
import { translations } from "@/lib/i18n";
import "./globals.css";
export const metadata: Metadata = {
  ...translations.es.meta,
  keywords: [
    "Cocoteo FM",
    "Mejor radio de GTA VI",
    "Radio Cocoteo",
    "Cocoteo Radio",
    "Coteo FM",
    "Radio Coteo en vivo",
    "Cocoteo FM en vivo",
    "Radio Cocoteo en directo",
    "Radio GTA VI",
    "Radio GTA VI en vivo",
    "Radio GTA 6",
    "Radio Vice City",
    "Radio Leonida",
  ],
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
