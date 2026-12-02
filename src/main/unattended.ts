import { app, BrowserWindow, Notification, powerMonitor, powerSaveBlocker } from "electron";
import { record } from "./activity";

let keepingAwake: number | null = null;

export function stayAwakeWhile(working: boolean) {
  if (working && keepingAwake === null) {
    keepingAwake = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!working && keepingAwake !== null) {
    powerSaveBlocker.stop(keepingAwake);
    keepingAwake = null;
  }
}

let watchingSleep = false;

export function watchSleep(onWake: () => void) {
  if (watchingSleep) return;
  watchingSleep = true;
  powerMonitor.on("suspend", () => {
    record({ name: "power", state: "sleep" });
    console.log("[power] sleep");
  });
  powerMonitor.on("resume", () => {
    record({ name: "power", state: "wake" });
    console.log("[power] wake");
    onWake();
  });
}

type DockMark = "!" | "✓";

let videosShown = 0;
let mark: DockMark | null = null;
let clearingMarkOnFocus = false;

function applyBadge() {
  app.dock?.setBadge(videosShown > 0 ? String(videosShown) : (mark ?? ""));
}

export function dockBadge(videosBeingMade: number) {
  videosShown = videosBeingMade;
  applyBadge();
}

function clearMarkOnFocus() {
  if (clearingMarkOnFocus) return;
  clearingMarkOnFocus = true;
  app.on("browser-window-focus", () => {
    mark = null;
    applyBadge();
  });
}

let openSession: (sessionId: string) => void = () => undefined;

export function onNoticeOpened(open: (sessionId: string) => void) {
  openSession = open;
}

const shownNotices = new Set<Notification>();

function showNotice(title: string, body: string, sessionId: string) {
  const notice = new Notification({ title, body });
  shownNotices.add(notice);
  const forget = () => shownNotices.delete(notice);
  notice.on("click", () => {
    forget();
    openSession(sessionId);
  });
  notice.on("close", forget);
  notice.on("failed", (_event, error) => {
    forget();
    console.warn("[notice] not shown:", error);
  });
  notice.show();
}

export function batchSettled(
  notice: { title: string; body: string; needsALook: boolean },
  sessionId: string,
) {
  if (BrowserWindow.getFocusedWindow()) return;
  mark = notice.needsALook || mark === "!" ? "!" : "✓";
  clearMarkOnFocus();
  applyBadge();
  app.dock?.bounce("informational");
  if (Notification.isSupported()) showNotice(notice.title, notice.body, sessionId);
}
