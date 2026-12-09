import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, nativeTheme, shell } from "electron";
import { startActivity } from "./activity";
import { startAgentAccess, stopAgentAccess } from "./agent/server";
import { repickAllBudgetModels } from "./budget";
import { registerIpc } from "./ipc";
import { startLog } from "./log";
import { startOrders } from "./make-order";
import { clearStaging, handleMediaProtocol, registerMediaSchemeBeforeAppReady } from "./media";
import { chooseDataFolder, superviseDevelopmentRestarts } from "./profiles";
import { confirmBeforeClosing, confirmBeforeQuitting, quitWithoutAskingOnSignals } from "./quit";
import { readSettings } from "./settings";
import { tidyStorage } from "./storage";
import { getWorkspace } from "./store";
import { onNoticeOpened } from "./unattended";
import { startRunner } from "./video/runner";

const TIDY_AFTER_START_MS = 15_000;
const TIDY_EVERY_MS = 6 * 60 * 60 * 1000;

function tidyStorageNow() {
  void tidyStorage().catch((error) => console.error("[storage] could not tidy", error));
}

function tidyStorageSoon() {
  setTimeout(tidyStorageNow, TIDY_AFTER_START_MS).unref();
  setInterval(tidyStorageNow, TIDY_EVERY_MS).unref();
}

function showAppIconInDevelopmentDock() {
  if (app.isPackaged) return;
  const icon = join(app.getAppPath(), "build/icon-dev.png");
  if (existsSync(icon)) app.dock?.setIcon(icon);
}

function allowOneRunningCopyPerDataFolder() {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    process.exit(0);
  }
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
}

function loadOptionalDevelopmentKeys() {
  if (app.isPackaged) return;
  const keysFile = join(app.getAppPath(), ".env.local");
  if (existsSync(keysFile)) process.loadEnvFile(keysFile);
}

const isMac = process.platform === "darwin";
const devServerUrl = process.env.ELECTRON_RENDERER_URL;
const SIDEBAR_COLOR_BEHIND_CONTENT = { dark: "#000000", light: "#f4f4f5" };

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: "M5 Studio",
    backgroundColor: nativeTheme.shouldUseDarkColors
      ? SIDEBAR_COLOR_BEHIND_CONTENT.dark
      : SIDEBAR_COLOR_BEHIND_CONTENT.light,
    ...(isMac
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 14, y: 13 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.once("ready-to-show", () => win.show());
  confirmBeforeClosing(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (devServerUrl && url.startsWith(devServerUrl)) return;
    event.preventDefault();
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
  return win;
}

async function showVideos(sessionId: string) {
  const win = BrowserWindow.getAllWindows()[0] ?? createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  const sessionStillExists = (await getWorkspace()).sessions.some((s) => s.id === sessionId);
  if (!sessionStillExists || win.isDestroyed()) return;
  const send = () => win.webContents.send("session:show-videos", { sessionId });
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send);
  else send();
}

const PRODUCT_DESCRIPTION =
  "Sản xuất hàng loạt video ngắn kể chuyện bằng AI: dựng series, viết kịch bản cùng trợ lý AI, quản lý thư viện nhân vật, sản phẩm và bối cảnh.";

function describeAppInAboutPanel() {
  app.setAboutPanelOptions({
    applicationName: app.getName(),
    applicationVersion: app.getVersion(),
    version: "",
    credits: PRODUCT_DESCRIPTION,
    copyright: `© ${new Date().getFullYear()} M5 Studio`,
  });
}

function startApp() {
  chooseDataFolder();
  startLog();
  allowOneRunningCopyPerDataFolder();
  loadOptionalDevelopmentKeys();
  startActivity();
  registerMediaSchemeBeforeAppReady();

  app.whenReady().then(() => {
    quitWithoutAskingOnSignals();
    showAppIconInDevelopmentDock();
    describeAppInAboutPanel();
    nativeTheme.themeSource = readSettings().theme;
    handleMediaProtocol();
    registerIpc();
    void clearStaging();
    createWindow();
    onNoticeOpened((sessionId) => {
      void showVideos(sessionId).catch((error) => console.error("[notice] open:", error));
    });
    void startRunner()
      .then(repickAllBudgetModels)
      .then(startOrders)
      .then(tidyStorageSoon)
      .catch((error) => console.error("[video] could not start", error));
    void startAgentAccess().catch((error) =>
      console.error("[agent] could not open the door for outside agents", error),
    );

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  confirmBeforeQuitting();
  app.on("will-quit", stopAgentAccess);

  app.on("window-all-closed", () => {
    if (!isMac) app.quit();
  });
}

if (!superviseDevelopmentRestarts()) startApp();
