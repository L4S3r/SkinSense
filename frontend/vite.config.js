import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_API_TARGET || env.VITE_API_BASE_URL || "http://localhost:5000";

  return {
    plugins: [react()],
    server: {
      port: 5173,
      allowedHosts: true,
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
        },
        "/analyze": {
          target,
          changeOrigin: true,
        },
        "/soaps": {
          target,
          changeOrigin: true,
        },
      },
    },
  };
});
