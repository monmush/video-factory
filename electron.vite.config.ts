import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: {
          index: resolve("src/main/index.ts"),
          "agent-bridge": resolve("src/agent-bridge/index.ts"),
        },
      },
    },
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { "@": resolve("src/renderer/src"), "@shared": resolve("src/shared") },
    },
    plugins: [react(), tailwindcss()],
  },
});
