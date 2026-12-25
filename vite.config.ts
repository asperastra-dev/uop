import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { licensesPlugin } from "./scripts/licenses.mjs";

export default defineConfig({
  plugins: [react(), licensesPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    // Tauri loads this exact address, so fail instead of moving to another port.
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: ["chrome111", "safari16.4"],
    // The licenses. They are loaded on a click.
    chunkSizeWarningLimit: 1000,
  },
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"] },
});
