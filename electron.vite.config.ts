import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { build, type Plugin } from "vite";

const BRIDGE_ENTRY = resolve("src/agent-bridge/index.ts");

function standaloneBridge(): Plugin {
  let outDir = "";
  return {
    name: "standalone-agent-bridge",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      await build({
        configFile: false,
        logLevel: "warn",
        build: {
          ssr: BRIDGE_ENTRY,
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          minify: false,
          rolldownOptions: {
            output: { format: "cjs", entryFileNames: "agent-bridge.js" },
          },
        },
      });
    },
  };
}

export default defineConfig({
  main: {
    plugins: [standaloneBridge()],
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { "@": resolve("src/renderer/src"), "@shared": resolve("src/shared") },
    },
    plugins: [react(), tailwindcss()],
  },
});
