import { chmod, writeFile } from "node:fs/promises";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from "electron";
import { clampTarget } from "../shared/board";
import { anotherTakeModels } from "../shared/copy-job";
import { type BudgetChoice, isBudgetModelId } from "../shared/cost/budget";
import { DATA_COPY_EXTENSION } from "../shared/data-copy";
import {
  type ClaudeTerminalAction,
  type DataCopyProgress,
  type IpcChannel,
  type IpcContract,
  MAX_IMPORT_PHOTOS,
  mediaUrl,
  type PictureAsk,
  type VoiceMakeAsk,
  type VoiceSampleAsk,
} from "../shared/ipc";
import { seriesModels } from "../shared/models";
import { isPictureShape, pictureModelIdOf } from "../shared/picture-models";
import { isChangeFor, isPictureKind } from "../shared/picture-prompt";
import { isStarterKind } from "../shared/starters";
import { usageData } from "../shared/usage-stats";
import { isRoleModelId } from "../shared/video-models";
import {
  cleanSpoken,
  DEFAULT_VOICE_MODEL,
  isVoiceModelId,
  type VoiceAsk,
} from "../shared/voice-models";
import { isVoiceSampleFile, isVoiceVariant } from "../shared/voice-takes";
import { cleanVoiceText, guessVoiceTraits } from "../shared/voices";
import { appAbout, installId, record } from "./activity";
import { readCostReport, writeActivityExport } from "./activity-export";
import { agentSpending, setDailyLimit, startSpendingOver } from "./agent/agent-spending";
import { connectClaude } from "./agent/claude-bundle";
import { afterAssetSaved, followVoices } from "./asset-saved";
import { createAsset, createProductBatch, deleteAsset, updateAsset } from "./assets";
import { balances, readMediaBalance } from "./balances";
import * as board from "./board";
import { pickBookend, saveSeriesBookends } from "./bookends";
import {
  type BudgetAsked,
  batchBudget,
  budgetPrices,
  fitToBudget,
  newSeriesBudgetPrices,
  setBudget,
  shortenScripts,
} from "./budget";
import { CHAT_FILE_EXTENSIONS, stageChatFiles } from "./chat/files";
import { chatInfo, rememberChoice } from "./chat/models";
import * as chat from "./chat/runtime";
import { claudeCodeStatus, findClaude, installClaude } from "./claude-code";
import { advanceFakeClaude, fakeClaudeActive } from "./claude-fake";
import { commitToVideos } from "./commit-videos";
import {
  type CopyProgress,
  dataCopyManifestIn,
  dataCopySize,
  exportDataCopy,
} from "./data-copy-file";
import { describeAsset } from "./describe";
import { devFeatures } from "./dev";
import { actionEvent, QUIET_CHANNELS, sessionWorkedOn } from "./ipc-activity";
import { editLine, removeLine } from "./line-edit";
import {
  makeAllOutsideOrder,
  orderQuote,
  orderVideos,
  stagingStoppedByHand,
  stopOrder,
} from "./make-order";
import {
  addMaterialToCharacter,
  listMaterial,
  removeMaterial,
  setMaterialReusable,
} from "./material";
import { IMAGE_EXTENSIONS, imageRefPath, stageImages } from "./media";
import { dataDir } from "./paths";
import { makePicture } from "./picture-maker";
import { pictureRefPath } from "./picture-path";
import {
  acceptPlaceFinding,
  checkPlaceImages,
  cleanPlacePhoto,
  estimateClean,
} from "./place-check";
import { writeProblemReport } from "./problem-report";
import * as products from "./product-change";
import { groupProducts } from "./product-grouping";
import {
  createProfile,
  deleteProfile,
  listProfiles,
  openDataCopyAsProfile,
  profilesUsable,
  switchProfile,
} from "./profiles";
import { productKeyStatus, saveKey } from "./providers";
import { childPath } from "./safe-path";
import { chooseSaveFolder, rememberedSaveFolder } from "./save-folder";
import { saveNewSeries, saveSeriesChange, startSession } from "./series-actions";
import { draftGuide } from "./series-guide";
import { readSettings, writeSettings } from "./settings";
import { exportSetup, importSetup, SETUP_EXTENSION } from "./setup-file";
import { addStarters } from "./starters";
import { storageUsage } from "./storage";
import {
  answerSeriesQuestion,
  approveSession,
  changeSeries,
  deleteSeries,
  deleteSession,
  getWorkspace,
  mutate,
  recordSessionWork,
  removeNote,
  updateNote,
  updateSession,
} from "./store";
import * as video from "./video/runner";
import { automaticTake, makeTake, sampleVersion } from "./voice-maker";
import { suggestVoices } from "./voice-suggestions";
import { pickUploadedVoice } from "./voice-upload";

type Handler<C extends IpcChannel> = (
  ...args: IpcContract[C]["args"]
) => IpcContract[C]["result"] | Promise<IpcContract[C]["result"]>;

function handle<C extends IpcChannel>(channel: C, handler: Handler<C>) {
  if (QUIET_CHANNELS.has(channel)) {
    ipcMain.handle(channel, (_event, ...args) => handler(...(args as IpcContract[C]["args"])));
    return;
  }
  ipcMain.handle(channel, async (_event, ...args) => {
    const started = Date.now();
    try {
      const workedOn = sessionWorkedOn(channel, args);
      if (workedOn) await recordSessionWork(workedOn);
      const result = await handler(...(args as IpcContract[C]["args"]));
      record(actionEvent(channel, args, Date.now() - started, null));
      return result;
    } catch (error) {
      record(actionEvent(channel, args, Date.now() - started, { error }));
      throw error;
    }
  });
}

const DATA_COPY_NOT_HERE = "Tệp này là bản sao toàn bộ dữ liệu, không nhập vào đây được.";
const PROGRESS_EVERY_MS = 250;

function progressSender(action: DataCopyProgress["action"]): CopyProgress {
  let sentAt = 0;
  let sentPercent = -1;
  return (done, total) => {
    const percent = total > 0 ? Math.floor((done / total) * 100) : 100;
    const now = Date.now();
    if (percent === sentPercent || (percent < 100 && now - sentAt < PROGRESS_EVERY_MS)) return;
    sentAt = now;
    sentPercent = percent;
    const progress: DataCopyProgress = { action, percent };
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send("data-copy:progress", progress);
    }
  };
}

const idsOf = (given: unknown): string[] =>
  Array.isArray(given) ? given.filter((id): id is string => typeof id === "string") : [];

export function registerIpc() {
  handle("app:info", () => ({
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    devFeatures: devFeatures(),
    dataDir: dataDir(),
  }));
  handle("app:open-data-dir", async () => {
    await shell.openPath(dataDir());
    return null;
  });
  handle("storage:usage", () => storageUsage());
  handle("agent:connect-claude", connectClaude);
  handle("agent:spending", agentSpending);
  handle("agent:set-daily-limit", setDailyLimit);
  handle("agent:start-spending-over", startSpendingOver);
  handle("app:problem-report", async () => {
    const file = await writeProblemReport({
      dataDir: dataDir(),
      destination: app.getPath("downloads"),
      about: { version: app.getVersion(), packaged: app.isPackaged },
    });
    shell.showItemInFolder(file);
    return { file };
  });
  handle("setup:export", async () => {
    const file = await exportSetup({
      dataDir: dataDir(),
      destination: app.getPath("downloads"),
      ws: await getWorkspace(),
      appVersion: app.getVersion(),
    });
    shell.showItemInFolder(file);
    return { file };
  });
  handle("setup:import", async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Nhập",
      properties: ["openFile"],
      filters: [{ name: "Thiết lập", extensions: [SETUP_EXTENSION, DATA_COPY_EXTENSION, "zip"] }],
    };
    const win = BrowserWindow.getFocusedWindow();
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const file = result.filePaths[0];
    if (result.canceled || !file) return null;
    const manifest = await dataCopyManifestIn(file);
    if (!manifest) {
      const added = await mutate((ws) => importSetup({ file, dataDir: dataDir(), ws }));
      return { kind: "setup" as const, ...added };
    }
    if (!profilesUsable()) throw new Error(DATA_COPY_NOT_HERE);
    await openDataCopyAsProfile({ file, manifest, onProgress: progressSender("open") });
    return { kind: "data-copy" as const };
  });
  handle("starters:add", ({ force, kind }) =>
    addStarters({ force: force === true, kind: isStarterKind(kind) ? kind : undefined }),
  );
  handle("data-copy:size", () => dataCopySize(dataDir()));
  handle("data-copy:export", async () => {
    if (video.isMakingVideo())
      throw new Error("Đang tạo video. Dừng video trước khi xuất dữ liệu.");
    const file = await exportDataCopy({
      dataDir: dataDir(),
      destination: app.getPath("downloads"),
      appVersion: app.getVersion(),
      install: installId(),
      onProgress: progressSender("export"),
    });
    shell.showItemInFolder(file);
    return { file };
  });
  handle("app:activity-export", async () => {
    const file = await writeActivityExport({
      dataDir: dataDir(),
      destination: app.getPath("downloads"),
      about: { install: installId(), ...appAbout() },
      workspace: await getWorkspace(),
    });
    shell.showItemInFolder(file);
    return { file };
  });
  handle("activity:screen", ({ route, params }) => {
    record({ name: "screen", route, params });
    return null;
  });
  handle("dev:profiles", listProfiles);
  handle("dev:create-profile", createProfile);
  handle("dev:switch-profile", switchProfile);
  handle("dev:delete-profile", deleteProfile);
  handle("theme:set", async (preference) => {
    if (!["system", "light", "dark"].includes(preference)) throw new Error("Unknown theme");
    nativeTheme.themeSource = preference;
    await writeSettings({ theme: preference });
    return null;
  });

  handle("workspace:get", getWorkspace);
  handle("series:create", ({ budget, ...input }) =>
    saveNewSeries(input, undefined, budgetAsked(budget)),
  );
  handle("series:draft-guide", draftGuide);
  handle("series:pick-bookend", pickBookend);
  handle("series:answer-guide", answerSeriesQuestion);
  handle("series:update", async ({ bookends, id, ...change }) => {
    if (bookends) await saveSeriesBookends(id, bookends);
    return saveSeriesChange(id, () => change);
  });
  handle("series:budget-prices", (seriesId) => budgetPrices(seriesId));
  handle("series:new-budget-prices", (models) => newSeriesBudgetPrices(seriesModels(models)));
  handle("series:set-budget", ({ seriesId, usd, seconds, model }) =>
    setBudget(
      seriesId,
      typeof usd === "number" ? usd : null,
      clampTarget(seconds) ?? undefined,
      budgetChoiceArg(model),
    ),
  );
  handle("notes:update", ({ id, text }) => updateNote(id, text));
  handle("notes:remove", removeNote);
  handle("series:delete", async (id) => {
    const ws = await getWorkspace();
    const sessions = await Promise.all(
      ws.sessions
        .filter((s) => s.seriesId === id)
        .map(async (s) => ({
          sessionId: s.id,
          agentId: (await board.getBoard(s.id).catch(() => null))?.agent?.sessionId,
        })),
    );
    await chat.forget(sessions);
    await video.abandonSessions(sessions.map((s) => s.sessionId));
    return deleteSeries(id);
  });
  handle("session:create", (input) => startSession(input));
  handle("session:update", async (input) => {
    if (input.archived === true && (await video.makingVideosIn(input.id))) {
      throw new Error("Đang tạo video, chưa lưu trữ được.");
    }
    const session = await updateSession(input);
    if (input.settings && "subtitles" in input.settings) {
      await video.followSubtitles(session.id);
    }
    return session;
  });
  handle("session:delete", async (id) => {
    const agentId = (await board.getBoard(id).catch(() => null))?.agent?.sessionId;
    await chat.forget([{ sessionId: id, agentId }]);
    await video.abandonSessions([id]);
    return deleteSession(id);
  });
  handle("session:approve", (sessionId, scriptIds) => commitToVideos(sessionId, scriptIds));

  handle("board:get", board.getBoard);
  handle("chat:send", chat.send);
  handle("chat:stop", chat.stop);
  handle("chat:discard", ({ sessionId, messageId }) => chat.discard(sessionId, messageId));
  handle("chat:resend", ({ sessionId, messageId }) => chat.resend(sessionId, messageId));
  handle("chat:choose", ({ sessionId, messageId, partId, option }) =>
    chat.choose(sessionId, messageId, partId, option),
  );
  handle("chat:apply-fix", ({ sessionId, messageId, partId }) =>
    chat.applyFix(sessionId, messageId, partId),
  );
  handle("chat:stage-files", ({ sessionId, files }) => stageChatFiles(sessionId, files));
  handle("chat:pick-files", async (sessionId) => {
    const options: Electron.OpenDialogOptions = {
      title: "Đính kèm tệp",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Ảnh, PDF, văn bản", extensions: CHAT_FILE_EXTENSIONS }],
    };
    const win = BrowserWindow.getFocusedWindow();
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled) return [];
    return stageChatFiles(
      sessionId,
      result.filePaths.map((path) => ({ name: path.split("/").at(-1) ?? "tệp", path })),
    );
  });
  handle("chat:info", ({ refresh }) => chatInfo(refresh));
  handle("chat:set-model", async ({ sessionId, choice }) => {
    await rememberChoice(choice);
    await chat.setSessionModel(sessionId, choice);
    return null;
  });
  handle("board:variant", ({ sessionId, scriptId, direction }) =>
    board.variant(sessionId, scriptId, direction),
  );
  handle("board:retry", ({ sessionId, scriptId }) => board.retry(sessionId, scriptId));
  handle("board:copy", ({ sessionId, scriptId }) => board.copy(sessionId, scriptId));
  handle("board:duplicate", async ({ sessionId, scriptIds }) => {
    const ids = Array.isArray(scriptIds) ? scriptIds.filter((id) => typeof id === "string") : [];
    const copies = await board.duplicate(sessionId, ids);
    for (const { sourceId, copyId } of copies) {
      await video
        .carryToCopy(sessionId, sourceId, copyId)
        .catch((e) => console.warn("[video] copy staging:", e.message));
    }
    return copies.map((c) => c.copyId);
  });
  handle("board:delete", async ({ sessionId, ids }) => {
    const active = (await video.jobsFor(sessionId)).some(
      (j) => ids.includes(j.scriptId) && (j.status === "running" || j.status === "waiting"),
    );
    if (active) throw new Error("Video của kịch bản này đang được tạo. Dừng video trước khi xóa.");
    return board.remove(sessionId, ids);
  });
  handle("board:restore", ({ sessionId, ids }) => board.restore(sessionId, ids));
  handle("board:pin", ({ sessionId, scriptId, pinned }) => board.pin(sessionId, scriptId, pinned));
  handle("board:undo", ({ sessionId, messageId }) => products.undoTurn(sessionId, messageId));
  handle("board:set-product", async ({ sessionId, scriptId, productId }) => {
    const change = await products.setProduct(sessionId, scriptId, productId);
    return change ? { scriptId: change.script.id } : null;
  });
  handle("board:undo-change", ({ sessionId, scriptId }) =>
    products.undoChange(sessionId, scriptId),
  );
  handle("board:edit-line", ({ sessionId, scriptId, index, was, text }) =>
    editLine(sessionId, scriptId, { index, was, text }),
  );
  handle("board:remove-line", ({ sessionId, scriptId, index, was }) =>
    removeLine(sessionId, scriptId, { index, was }),
  );
  handle("board:link-speaker", async ({ sessionId, speaker, characterId }) => {
    await board.linkSpeaker(sessionId, speaker, characterId);
    const { ws, session } = await board.findSession(sessionId);
    const series = ws.series.find((s) => s.id === session.seriesId);
    if (series && !series.characterIds.includes(characterId)) {
      await changeSeries(series.id, (current) => ({
        characterIds: [...new Set([...current.characterIds, characterId])],
      }));
    }
    return null;
  });

  handle("assets:pick-images", async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Chọn ảnh tham chiếu",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Ảnh", extensions: IMAGE_EXTENSIONS }],
    };
    const win = BrowserWindow.getFocusedWindow();
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : stageImages(result.filePaths);
  });
  handle("assets:stage-paths", stageImages);
  handle("assets:create", async (input) => afterAssetSaved(await createAsset(input)));
  handle("assets:create-batch", createProductBatch);
  handle("products:group", ({ stagedIds }) => {
    if (stagedIds.length > MAX_IMPORT_PHOTOS) {
      throw new Error(`Tối đa ${MAX_IMPORT_PHOTOS} ảnh mỗi lần nhập`);
    }
    return groupProducts(stagedIds.map((id) => imageRefPath({ source: "staged", id })));
  });
  handle("assets:update", async (id, input) => afterAssetSaved(await updateAsset(id, input)));
  handle("assets:delete", async (id) => {
    const using = await board.approvedSessionsUsing(id);
    if (using.length) {
      throw new Error(`Đang dùng trong kịch bản đã duyệt: ${using.join(", ")}`);
    }
    return deleteAsset(id);
  });
  const askedText = (value: unknown) => (typeof value === "string" ? value : "");
  handle("assets:describe", async ({ kind, name, text, images }) =>
    describeAsset(kind, name, askedText(text), await Promise.all(images.map(pictureRefPath))),
  );

  handle("voices:suggest", suggestVoices);
  const sampleUrl = async (file: string) => {
    const version = await sampleVersion(file);
    return version === null ? null : mediaUrl.voice(file, version);
  };
  const MAX_VOICE_URLS = 200;
  handle("voices:urls", async (files) => {
    const asked = Array.isArray(files) ? files.slice(0, MAX_VOICE_URLS) : [];
    const urls: Record<string, string | null> = {};
    for (const file of asked) {
      if (typeof file !== "string") continue;
      urls[file] = isVoiceSampleFile(file) ? await sampleUrl(file) : null;
    }
    return urls;
  });
  const characterOf = (ask: VoiceSampleAsk) =>
    guessVoiceTraits(askedText(ask.name), askedText(ask.description));
  const voiceAskOf = (ask: VoiceMakeAsk): VoiceAsk => {
    const text = cleanVoiceText(askedText(ask.text));
    if (!text) throw new Error("Chưa có mô tả giọng");
    if (ask.model !== null && !isVoiceModelId(ask.model)) throw new Error("Invalid voice model");
    if (!isVoiceVariant(ask.variant)) throw new Error("Invalid voice variant");
    return {
      text,
      character: characterOf(ask),
      model: ask.model ?? DEFAULT_VOICE_MODEL,
      spoken: cleanSpoken(askedText(ask.spoken)),
      variant: ask.variant,
    };
  };
  handle("voices:default-take", (ask) => automaticTake(askedText(ask.text), characterOf(ask)));
  handle("voices:make", async (ask) => {
    const take = await makeTake(voiceAskOf(ask));
    followVoices();
    const url = await sampleUrl(take.file);
    if (!url) throw new Error("Không tìm thấy giọng vừa tạo");
    return { take, url };
  });
  handle("voices:pick-upload", pickUploadedVoice);

  const pictureOrderOf = async (ask: PictureAsk) => {
    if (!isPictureKind(ask.kind)) throw new Error("Invalid picture kind");
    const model = ask.model === null ? null : pictureModelIdOf(ask.model);
    if (model === undefined) throw new Error("Invalid picture model");
    if (!isPictureShape(ask.shape)) throw new Error("Invalid picture shape");
    if (ask.change !== null && !isChangeFor(ask.kind, ask.change)) {
      throw new Error("Invalid picture change");
    }
    return {
      kind: ask.kind,
      text: askedText(ask.text),
      name: askedText(ask.name),
      model,
      shape: ask.shape,
      change: ask.change,
      referencePath: ask.reference ? await pictureRefPath(ask.reference) : null,
    };
  };
  handle("pictures:make", async (ask) => makePicture(await pictureOrderOf(ask)));

  handle("assets:check-place", ({ images }) => checkPlaceImages(images));
  handle("assets:estimate-clean", estimateClean);
  handle("assets:accept-place-finding", acceptPlaceFinding);
  handle("assets:clean-place-photo", async ({ image, finding }) =>
    cleanPlacePhoto(await pictureRefPath(image), finding),
  );

  handle("material:list", listMaterial);
  handle("material:set-reusable", ({ seriesId, itemId, reusable }) =>
    setMaterialReusable(seriesId, itemId, reusable),
  );
  handle("material:remove", ({ seriesId, itemId }) => removeMaterial(seriesId, itemId));
  handle("material:add-to-character", ({ seriesId, itemId }) =>
    addMaterialToCharacter(seriesId, itemId),
  );

  handle("video:jobs", async (sessionId) => ({
    jobs: await video.jobsFor(sessionId),
    averages: video.currentAverages(),
  }));
  handle("video:paid-work", (sessionIds) =>
    video.paidWorkOf(
      Array.isArray(sessionIds) ? sessionIds.filter((id) => typeof id === "string") : [],
    ),
  );
  handle("video:making", video.videosBeingMadeNow);
  handle("video:start", ({ sessionId, scriptId }) => video.start(sessionId, scriptId));
  handle("video:stage", ({ sessionId, scriptIds, again }) =>
    video.stage(
      sessionId,
      Array.isArray(scriptIds) ? scriptIds.filter((id) => typeof id === "string") : [],
      again === true,
    ),
  );
  handle("video:stage-stop", async ({ sessionId, scriptId }) => {
    await stagingStoppedByHand(sessionId, scriptId);
    return video.stopStaging(sessionId, scriptId);
  });
  handle("video:direct", ({ sessionId, scriptId, words, want, at }) =>
    video.direct(sessionId, scriptId, {
      ...(words ? { words } : {}),
      want,
      ...(at ? { at } : {}),
    }),
  );
  handle("video:make-all", async ({ sessionId, scriptIds }) => {
    if (scriptIds.length) await commitToVideos(sessionId, scriptIds);
    return makeAllOutsideOrder(sessionId);
  });
  handle("video:stop", ({ sessionId, scriptId }) => video.stop(sessionId, scriptId));
  handle("video:order-price", ({ sessionId, scriptIds }) =>
    orderQuote(
      sessionId,
      Array.isArray(scriptIds)
        ? scriptIds.filter((id): id is string => typeof id === "string")
        : [],
    ),
  );
  handle("video:order", async ({ sessionId, scriptIds, shownMaxUsd }) => {
    if (typeof shownMaxUsd !== "number" || !Number.isFinite(shownMaxUsd)) {
      throw new Error("Giá không hợp lệ");
    }
    await orderVideos(
      sessionId,
      Array.isArray(scriptIds)
        ? scriptIds.filter((id): id is string => typeof id === "string")
        : [],
      shownMaxUsd,
    );
    return null;
  });
  handle("video:stop-all", async ({ sessionId }) => {
    await stopOrder(sessionId);
    return video.stopAll(sessionId);
  });
  handle("budget:batch", (sessionId) => batchBudget(sessionId));
  handle("budget:shorten", ({ sessionId, scriptIds }) =>
    shortenScripts(sessionId, idsOf(scriptIds)),
  );
  handle("video:fit-budget", ({ sessionId, scriptIds }) =>
    fitToBudget(sessionId, idsOf(scriptIds)),
  );
  handle("video:keep-over-budget", async ({ sessionId, scriptId }) => {
    await video.keepOverBudget(sessionId, scriptId);
    return null;
  });
  handle("video:continue-at-ceiling", ({ sessionId, scriptId, shownUsd }) => {
    if (typeof shownUsd !== "number" || !Number.isFinite(shownUsd)) {
      throw new Error("Giá không hợp lệ");
    }
    return video.continueAtCeiling(sessionId, scriptId, shownUsd);
  });
  handle("video:stop-at-ceiling", ({ sessionId, scriptId }) =>
    video.stopAtCeiling(sessionId, scriptId),
  );
  handle("video:retry-shot", ({ sessionId, scriptId, shot, note, model }) =>
    video.retryShot(
      sessionId,
      scriptId,
      shot,
      typeof note === "string" ? note : undefined,
      model === undefined ? undefined : String(model),
    ),
  );
  handle("video:fix", ({ sessionId, scriptId, changes }) =>
    video.fix(sessionId, scriptId, changes),
  );
  handle("video:draft-words", async ({ sessionId, scriptId, line, text }) => {
    await video.draftWords(sessionId, scriptId, line, text);
    return null;
  });
  handle("video:suggest-words", async ({ sessionId, scriptId, line }) => ({
    text: await video.suggestWords(sessionId, scriptId, Number(line)),
  }));
  handle("video:restore", ({ sessionId, scriptId }) => video.restore(sessionId, scriptId));
  handle("video:remake", ({ sessionId, scriptId }) => video.remake(sessionId, scriptId));
  handle("video:fresh-picture", ({ sessionId, scriptId, frameId, fresh }) =>
    video.setFreshPicture(sessionId, scriptId, frameId, fresh === true),
  );
  handle("video:tempo", ({ sessionId, scriptId, tempo }) =>
    video.setTempo(sessionId, scriptId, tempo),
  );
  handle("video:tempo-picked", ({ sessionId, tempo }) => video.setPickedTempo(sessionId, tempo));
  handle("video:pick", ({ sessionId, scriptIds, picked }) =>
    video.pickVideos(sessionId, scriptIds, picked),
  );
  handle("video:models", ({ sessionId, scriptId, kind, id }) =>
    video.pickModel(sessionId, scriptId, kind, id),
  );
  handle("video:another", async ({ sessionId, scriptId, speech }) => {
    if (!isRoleModelId("speech", speech)) throw new Error("Không tìm thấy mô hình này");
    const used = await video.modelsOfStartedVideo(sessionId, scriptId);
    const copies = await board.duplicate(sessionId, [scriptId]);
    const copyId = copies[0]?.copyId;
    if (!copyId) throw new Error("Không tìm thấy kịch bản");
    try {
      await board.scriptsToCommit(sessionId, [copyId]);
    } catch (error) {
      await board.remove(sessionId, [copyId]);
      throw error;
    }
    await video.carryToCopy(sessionId, scriptId, copyId, anotherTakeModels(used, speech));
    await approveSession(sessionId, [copyId]);
    return copyId;
  });
  handle("video:save", ({ sessionId, scriptId }) => video.saveFinal(sessionId, scriptId));
  handle("video:save-many", async ({ sessionId }) => {
    const saved = await video.saveFinals(sessionId);
    if (saved && saved.failed.length === 0) {
      const error = await shell.openPath(saved.folder);
      if (error) console.warn("[video] could not open the folder:", error);
    }
    return saved;
  });
  handle("video:save-folder", rememberedSaveFolder);
  handle("video:choose-save-folder", chooseSaveFolder);

  handle("usage:balances", balances);
  handle("usage:media-balance", readMediaBalance);
  handle("usage:stats", async () =>
    usageData(await readCostReport(dataDir(), await getWorkspace())),
  );

  handle("product-key:status", productKeyStatus);
  handle("product-key:save", async (key) => {
    if (video.isMakingVideo() && (await productKeyStatus()).present) {
      return { ok: false, error: "Đang tạo video. Đợi xong rồi đổi mã." };
    }
    const saved = await saveKey(typeof key === "string" ? key : "");
    if (saved.ok) void readMediaBalance();
    return saved;
  });

  const aiStatus = async () => ({
    textProvider: readSettings().textProvider,
    claudeCode: await claudeCodeStatus(),
  });
  handle("ai:status", aiStatus);
  handle("ai:open-terminal", async (action) => {
    if (action !== "install" && action !== "login" && action !== "switch") {
      throw new Error("Unknown action");
    }
    if (action === "switch" && (board.isWriting() || video.isStaging())) {
      throw new Error("AI đang làm việc. Chờ xong rồi đổi tài khoản.");
    }
    if (fakeClaudeActive()) {
      if (action !== "switch") void advanceFakeClaude();
      return null;
    }
    const claude = `'${((await findClaude()) ?? "claude").replace(/'/g, "'\\''")}'`;
    const commands: Record<ClaudeTerminalAction, string> = {
      install: "curl -fsSL https://claude.ai/install.sh | bash",
      login: `${claude} auth login`,
      switch: `${claude} auth logout\n${claude} auth login`,
    };
    const command = commands[action];
    const configDir = process.env.CLAUDE_CONFIG_DIR;
    const exportConfig = configDir
      ? `export CLAUDE_CONFIG_DIR='${configDir.replace(/'/g, "'\\''")}'\n`
      : "";
    const script = childPath(dataDir(), `claude-${action}.command`);
    await writeFile(script, `#!/bin/zsh -l\n${exportConfig}${command}\n`, "utf8");
    await chmod(script, 0o755);
    const error = await shell.openPath(script);
    if (error) throw new Error(error);
    return null;
  });
  handle("ai:install-claude", installClaude);
  handle("ai:onboarded", () => readSettings().onboarded);
  handle("ai:finish-onboarding", async (input) => {
    await writeSettings({
      onboarded: true,
      ...(input?.useClaude === true && { textProvider: "claude-code" as const }),
    });
    return null;
  });
  handle("ai:set-text-provider", async (provider) => {
    if (provider !== "fal" && provider !== "claude-code") throw new Error("Unknown provider");
    if (provider === "fal" && !devFeatures()) throw new Error("Unknown provider");
    await writeSettings({ textProvider: provider });
    return aiStatus();
  });
}

const budgetChoiceArg = (model: unknown): BudgetChoice | undefined =>
  model === null ? null : isBudgetModelId(model) ? model : undefined;

function budgetAsked(
  given: { usd?: unknown; seconds?: unknown; model?: unknown } | undefined,
): BudgetAsked | undefined {
  if (typeof given?.usd !== "number") return undefined;
  const seconds = clampTarget(given.seconds);
  const model = budgetChoiceArg(given.model);
  return {
    usd: given.usd,
    ...(seconds === null ? {} : { seconds }),
    ...(model === undefined ? {} : { model }),
  };
}
