import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const server = {
  port: 5173,
  strictPort: true,
  proxy: {
    "/api": "http://localhost:5001",
    "/socket.io": { target: "http://localhost:5001", ws: true },
  },
};
export default defineConfig({
  plugins: [react(), tailwind()],
  server,
  preview: server,
});
