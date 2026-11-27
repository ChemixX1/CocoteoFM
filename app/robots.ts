import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  if (process.env.COCOTEO_SURFACE === "cabina") return { rules: {userAgent: "*", disallow: "/"} };
  return { rules: { userAgent: "*", allow: "/", disallow: "/api/" }, sitemap: siteUrl + "/sitemap.xml" };
}
