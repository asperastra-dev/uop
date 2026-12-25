import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    // Tauri loads this exact address, so fail instead of moving to another port.
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: ["chrome111", "safari16.4"] },
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"] },
});
