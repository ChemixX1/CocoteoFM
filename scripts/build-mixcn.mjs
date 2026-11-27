import { fileURLToPath } from "node:url";
import { build } from "vite";
import tailwind from "@tailwindcss/postcss";

const project = fileURLToPath(new URL("../", import.meta.url));
await build({
  configFile: false,
  root: fileURLToPath(new URL("../vendor/mixcn/", import.meta.url)),
  publicDir: false,
  base: "/mixcn/",
  resolve: { alias: { "@": project } },
  css: { postcss: { plugins: [tailwind()] } },
  build: {
    outDir: fileURLToPath(new URL("../public/mixcn/", import.meta.url)),
    emptyOutDir: false,
  },
});
