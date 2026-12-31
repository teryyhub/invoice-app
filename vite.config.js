import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-supabase": ["@supabase/supabase-js"],
          "vendor-data": ["@tanstack/react-query", "dexie"],
          "vendor-dates": ["date-fns"],
          "vendor-xlsx": ["xlsx"],
          "vendor-pdf": ["jspdf", "html2canvas"],
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: "https://sivacholainvoices.vercel.app",
        changeOrigin: true,
      },
    },
  },
});
