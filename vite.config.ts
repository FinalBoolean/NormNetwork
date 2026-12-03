import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  // Express serves public/ itself. Keeping it out of dist/ means dist/assets
  // holds only content-hashed bundles, which app.ts caches for a year.
  publicDir: false,
  build: { manifest: true, rollupOptions: { input: "src/main.tsx" } },
});
