import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

// Politique de sécurité du contenu : seulement en production (le serveur de développement a besoin de scripts en ligne pour le rechargement à chaud).
// Les images viennent de l'API (https) ; tout le reste vient de l'application.
const csp = (): Plugin => ({
  name: "heavymp-csp",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      },
      injectTo: "head-prepend",
    },
  ],
});

// L'interface est une application Vite/React chargée par Electron (file:// une fois packagée) : base relative, routeur à base de « # ».
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), csp()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, target: "chrome140" },
  server: { port: 5173, strictPort: true },
});
