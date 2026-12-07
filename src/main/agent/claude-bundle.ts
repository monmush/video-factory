import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { app, nativeImage, shell } from "electron";
import { zipSync } from "fflate";
import iconPath from "../../../build/icon.png?asset";
import { connectionDir } from "./connection";
import { plainTools, sessionTools } from "./server";

const BRIDGE_FILE = "agent-bridge.js";
const ICON_SIDE = 512;

function portable(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(home + sep) ? `\${HOME}${path.slice(home.length)}` : path;
}

function manifest() {
  const dev = !app.isPackaged;
  return {
    manifest_version: "0.3",
    name: dev ? "m5-studio-dev" : "m5-studio",
    display_name: dev ? "M5 Studio (dev)" : "M5 Studio",
    version: app.getVersion(),
    description:
      "Đọc series, Thư viện, kịch bản và dàn dựng trong M5 Studio; sửa kịch bản và dàn dựng. Các bước tốn tiền vẫn do bạn bấm trong ứng dụng.",
    author: { name: "M5 Studio" },
    icon: "icon.png",
    server: {
      type: "node",
      entry_point: "server/index.js",
      mcp_config: {
        command: "node",
        args: [`\${__dirname}/server/index.js`, portable(connectionDir())],
        env: {},
      },
    },
    tools: [...plainTools(), ...sessionTools()].map((t) => ({
      name: t.name,
      description: t.description,
    })),
    tools_generated: true,
    compatibility: { platforms: ["darwin", "win32"], runtimes: { node: ">=18.0.0" } },
  };
}

async function icon(): Promise<Uint8Array> {
  const image = nativeImage.createFromPath(iconPath);
  return image.resize({ width: ICON_SIDE, height: ICON_SIDE, quality: "best" }).toPNG();
}

export async function makeClaudeBundle(): Promise<string> {
  const bridge = await readFile(join(__dirname, BRIDGE_FILE));
  const zip = zipSync({
    "manifest.json": new TextEncoder().encode(`${JSON.stringify(manifest(), null, 2)}\n`),
    "icon.png": await icon(),
    "server/index.js": new Uint8Array(bridge),
  });
  const file = join(connectionDir(), app.isPackaged ? "M5 Studio.mcpb" : "M5 Studio (dev).mcpb");
  await mkdir(connectionDir(), { recursive: true, mode: 0o700 });
  await writeFile(file, zip);
  return file;
}

export async function connectClaude(): Promise<null> {
  const file = await makeClaudeBundle();
  const failure = await shell.openPath(file);
  if (failure) {
    shell.showItemInFolder(file);
    throw new Error("Chưa mở được Claude. Mở tệp vừa hiện bằng Claude để kết nối.");
  }
  return null;
}
