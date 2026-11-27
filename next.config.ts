import type { NextConfig } from "next";
import { boothUrl, siteUrl } from "./lib/site-url";

const isBooth = process.env.COCOTEO_SURFACE === "cabina";
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_RADIO_HOME: isBooth ? siteUrl : "/" },
  async redirects() {
    if (isBooth) return [{ source: "/", destination: "/cabina", permanent: false }];
    return process.env.VERCEL_ENV === "production"
      ? [{ source: "/cabina", destination: boothUrl + "/cabina", permanent: false }]
      : [];
  },
  async rewrites() {
    return { beforeFiles: isBooth ? [
      { source: "/google369c08aa911df633.html", destination: "/404" },
      { source: "/api/station/:path*", destination: siteUrl + "/api/station/:path*" },
      { source: "/api/payments/:path*", destination: siteUrl + "/api/payments/:path*" },
    ] : [], afterFiles: [], fallback: [] };
  },
  async headers() {
    return isBooth ? [{ source: "/:path*", headers: [{key:"X-Robots-Tag", value:"noindex, nofollow"}] }] : [];
  },
};

export default nextConfig;
