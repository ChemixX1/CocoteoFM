import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Cabina | Cocoteo FM", robots: { index: false, follow: false }, alternates: { canonical: null },
};
export default function CabinaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
