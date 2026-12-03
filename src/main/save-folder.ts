import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { BrowserWindow, dialog } from "electron";
import { readSettings, writeSettings } from "./settings";

async function isWritableFolder(folder: string): Promise<boolean> {
  try {
    if (!(await stat(folder)).isDirectory()) return false;
    await access(folder, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export async function rememberedSaveFolder(): Promise<string | null> {
  const folder = readSettings().saveFolder;
  const usable =
    typeof folder === "string" && isAbsolute(folder) && (await isWritableFolder(folder));
  return usable ? folder : null;
}

async function folderFromPicker(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: "Chọn thư mục lưu video",
    buttonLabel: "Lưu vào đây",
    properties: ["openDirectory", "createDirectory"],
  };
  const win = BrowserWindow.getFocusedWindow();
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  const folder = result.filePaths[0];
  return result.canceled || !folder ? null : folder;
}

export async function chooseSaveFolder(): Promise<string | null> {
  const folder = await folderFromPicker();
  if (folder) await writeSettings({ saveFolder: folder });
  return folder;
}

export const saveFolderForBatch = async (): Promise<string | null> =>
  (await rememberedSaveFolder()) ?? (await chooseSaveFolder());
