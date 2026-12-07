import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeImage } from "electron";
import { z } from "zod";
import type { Asset, AssetKind, Series, Workspace } from "../../shared/ipc";
import {
  AUTO_LABEL,
  KIND_LABEL,
  MODEL_KIND_ORDER,
  modelName,
  resolvedModels,
} from "../../shared/models";
import { NOTE_AREA_LABEL, type Note } from "../../shared/notes";
import {
  directionText,
  effectiveMention,
  PRODUCT_MENTION_LABEL,
  seriesTargetSec,
} from "../../shared/series-guide";
import { sessionSteps } from "../../shared/session-steps";
import { frameFor } from "../../shared/video-job";
import * as board from "../board";
import { assetDir, videoFile } from "../media";
import { materialDir, mediaDir } from "../paths";
import { childPathOrNull } from "../safe-path";
import { getWorkspace } from "../store";
import * as video from "../video/runner";
import type { ToolTerms } from "./outside-policy";

export type OutsideResult =
  | { kind: "text"; text: string }
  | { kind: "image"; text: string; data: string; mimeType: "image/jpeg" };

export interface OutsideTool extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly: true;
  execute(args: unknown): Promise<OutsideResult>;
}

interface OutsideToolDef<S extends z.ZodRawShape> {
  name: string;
  description: string;
  shape: S;
  run(args: z.infer<z.ZodObject<S>>): Promise<string | OutsideResult>;
}

const define = <S extends z.ZodRawShape>(def: OutsideToolDef<S>): OutsideTool => ({
  name: def.name,
  description: def.description,
  shape: def.shape,
  cost: "free",
  reach: "outside",
  readOnly: true,
  async execute(args) {
    const parsed = z.object(def.shape).safeParse(args ?? {});
    if (!parsed.success) throw new Error("Tham số không hợp lệ");
    const result = await def.run(parsed.data);
    return typeof result === "string" ? { kind: "text", text: result } : result;
  },
});

const KIND_NAME: Record<AssetKind, string> = {
  character: "nhân vật",
  product: "sản phẩm",
  environment: "bối cảnh",
};

const KIND_ARG = { character: "character", product: "product", place: "environment" } as const;

const PICTURE_LONG_SIDE = 1024;
const PICTURE_QUALITY = 80;

const key = (s: string) => s.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();

function seriesArg(ws: Workspace, ref: string): Series {
  const series = ws.series.find((s) => s.id === ref || key(s.name) === key(ref));
  if (!series) throw new Error(`Không có series "${ref}". Dùng list_series để xem các series.`);
  return series;
}

function assetArg(ws: Workspace, ref: string): Asset {
  const asset = ws.assets.find(
    (a) => a.id === ref || key(a.handle) === key(ref) || key(a.name) === key(ref),
  );
  if (!asset) throw new Error(`Thư viện không có "${ref}". Dùng list_library để xem.`);
  return asset;
}

const assetLine = (a: Asset) => `- ${a.name} (@${a.handle}, id ${a.id})`;

const notesText = (notes: Note[] | undefined) =>
  notes?.length ? notes.map((n) => `- (${NOTE_AREA_LABEL[n.area]}) ${n.text}`).join("\n") : "";

function modelsText(series: Series): string {
  const chosen = resolvedModels(series.models);
  return MODEL_KIND_ORDER.map((kind) => {
    const name = modelName(kind, chosen[kind]);
    return `- ${KIND_LABEL[kind]}: ${series.models?.[kind] ? name : `${AUTO_LABEL} (${name})`}`;
  }).join("\n");
}

async function sessionLine(sessionId: string) {
  const { session } = await board.findSession(sessionId);
  const scripts = (await board.getBoard(sessionId)).scripts;
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, j]));
  const steps = sessionSteps(session, scripts, jobs);
  const state = [
    `${steps.scripts} kịch bản`,
    steps.staged ? `${steps.staged} đã dàn dựng` : "",
    steps.staging ? `${steps.staging} đang dàn dựng` : "",
    steps.toStage ? `${steps.toStage} cần dàn dựng` : "",
    steps.sent ? `${steps.sent} đã gửi làm video` : "",
    steps.done ? `${steps.done} video xong` : "",
    steps.running ? `${steps.running} video đang tạo` : "",
    steps.waiting ? `${steps.waiting} video chờ người dùng` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const archived = session.archivedAt ? " [đã lưu trữ]" : "";
  return `- ${session.name || "(chưa đặt tên)"} (id ${session.id}, tạo ${session.createdAt.slice(0, 10)})${archived}: ${state}`;
}

async function smallPicture(file: string): Promise<{ data: string; mimeType: "image/jpeg" }> {
  const image = nativeImage.createFromBuffer(await readFile(file));
  if (image.isEmpty()) throw new Error("Không mở được ảnh này");
  const { width, height } = image.getSize();
  const scale = Math.min(1, PICTURE_LONG_SIDE / Math.max(width, height));
  const sized =
    scale < 1
      ? image.resize({
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          quality: "good",
        })
      : image;
  return { data: sized.toJPEG(PICTURE_QUALITY).toString("base64"), mimeType: "image/jpeg" };
}

export const OUTSIDE_TOOLS: readonly OutsideTool[] = [
  define({
    name: "list_series",
    description:
      "Danh sách series trong M5 Studio: id, tên, một dòng định hướng, số phiên làm việc. Bắt đầu từ đây.",
    shape: {},
    async run() {
      const ws = await getWorkspace();
      if (!ws.series.length) return "Chưa có series nào.";
      return ws.series
        .map((s) => {
          const sessions = ws.sessions.filter((x) => x.seriesId === s.id && !x.archivedAt).length;
          return `- ${s.name} (id ${s.id}): ${sessions} phiên làm việc`;
        })
        .join("\n");
    },
  }),

  define({
    name: "read_series",
    description:
      "Đọc đầy đủ một series như người dùng thấy: định hướng, độ dài mặc định, cách nhắc sản phẩm, nhân vật (kèm giọng), sản phẩm, bối cảnh, mô hình đã chọn và ghi nhớ của series. series là id hoặc tên.",
    shape: { series: z.string().min(1) },
    async run({ series: ref }) {
      const ws = await getWorkspace();
      const series = seriesArg(ws, ref);
      const pick = (ids: string[]) => ws.assets.filter((a) => ids.includes(a.id));
      const characters = pick(series.characterIds).map(
        (a) => `${assetLine(a)}${a.voice ? `\n  Giọng: ${a.voice}` : ""}`,
      );
      const products = pick(series.productIds).map(assetLine);
      const places = pick(series.environmentIds).map(assetLine);
      const notes = notesText(series.notes);
      return [
        `Series ${series.name} (id ${series.id})`,
        `Định hướng:\n${directionText(series) || "(chưa có)"}`,
        `Độ dài mặc định: ${seriesTargetSec(series)} giây`,
        `Cách nhắc sản phẩm: ${PRODUCT_MENTION_LABEL[effectiveMention(series.guide, series.productIds.length)]}`,
        `Nhân vật:\n${characters.join("\n") || "(chưa có)"}`,
        `Sản phẩm:\n${products.join("\n") || "(chưa có)"}`,
        `Bối cảnh:\n${places.join("\n") || "(chưa có)"}`,
        `Mô hình:\n${modelsText(series)}`,
        notes ? `Ghi nhớ của series:\n${notes}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    },
  }),

  define({
    name: "list_sessions",
    description:
      "Danh sách phiên làm việc của một series, mới nhất trước, kèm trạng thái (số kịch bản, dàn dựng, video). Các công cụ về kịch bản, dàn dựng và video cần id phiên từ đây.",
    shape: {
      series: z.string().min(1).describe("id hoặc tên series"),
      archived: z.boolean().optional().describe("true: gồm cả phiên đã lưu trữ"),
    },
    async run({ series: ref, archived }) {
      const ws = await getWorkspace();
      const series = seriesArg(ws, ref);
      const sessions = ws.sessions
        .filter((s) => s.seriesId === series.id && (archived || !s.archivedAt))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (!sessions.length) return `Series ${series.name} chưa có phiên làm việc nào.`;
      return (await Promise.all(sessions.map((s) => sessionLine(s.id)))).join("\n");
    },
  }),

  define({
    name: "list_library",
    description:
      "Danh sách Thư viện: nhân vật, sản phẩm, bối cảnh, kèm id, @handle, số ảnh và giọng của nhân vật. kind lọc theo loại.",
    shape: { kind: z.enum(["character", "product", "place"]).optional() },
    async run({ kind }) {
      const ws = await getWorkspace();
      const assets = ws.assets.filter((a) => !kind || a.kind === KIND_ARG[kind]);
      if (!assets.length) return "Thư viện chưa có gì.";
      return assets
        .map(
          (a) =>
            `${assetLine(a)} [${KIND_NAME[a.kind]}, ${a.images.length} ảnh]${a.voice ? ` Giọng: ${a.voice}` : ""}`,
        )
        .join("\n");
    },
  }),

  define({
    name: "read_library_item",
    description:
      "Đọc một mục Thư viện: mô tả, ảnh (đánh số để xem bằng view_library_picture), giọng của nhân vật, các series đang dùng. item là id, @handle hoặc tên.",
    shape: { item: z.string().min(1) },
    async run({ item }) {
      const ws = await getWorkspace();
      const asset = assetArg(ws, item);
      const usedBy = ws.series
        .filter(
          (s) =>
            s.characterIds.includes(asset.id) ||
            s.productIds.includes(asset.id) ||
            s.environmentIds.includes(asset.id),
        )
        .map((s) => s.name);
      return [
        `${asset.name} (@${asset.handle}, id ${asset.id}), ${KIND_NAME[asset.kind]}`,
        asset.description ? `Mô tả: ${asset.description}` : "",
        asset.voice ? `Giọng: ${asset.voice}` : "",
        asset.contains?.length ? `Gồm: ${asset.contains.join(", ")}` : "",
        `Ảnh: ${asset.images.length ? asset.images.map((_, i) => `ảnh ${i + 1}`).join(", ") : "chưa có"}`,
        `Series dùng: ${usedBy.join(", ") || "chưa có"}`,
      ]
        .filter(Boolean)
        .join("\n");
    },
  }),

  define({
    name: "view_library_picture",
    description:
      "Xem một ảnh của mục Thư viện (thu nhỏ). item là id, @handle hoặc tên; picture là số ảnh, mặc định 1.",
    shape: { item: z.string().min(1), picture: z.number().int().min(1).optional() },
    async run({ item, picture }) {
      const ws = await getWorkspace();
      const asset = assetArg(ws, item);
      const number = picture ?? 1;
      const image = asset.images[number - 1];
      if (!image) throw new Error(`${asset.name} có ${asset.images.length} ảnh.`);
      const file = childPathOrNull(assetDir(asset.id), image.file);
      if (!file) throw new Error("Không mở được ảnh này");
      return { kind: "image", text: `${asset.name}, ảnh ${number}`, ...(await smallPicture(file)) };
    },
  }),

  define({
    name: "view_scene_picture",
    description:
      "Xem khung hình của một cảnh trong dàn dựng hoặc video (thu nhỏ): ảnh đã vẽ cho cảnh, hoặc ảnh lấy lại từ tư liệu series. session là id phiên, script là số kịch bản, shot là số cảnh (read_video).",
    shape: {
      session: z.string().min(1),
      script: z.number().int().min(1),
      shot: z.number().int().min(1),
    },
    async run({ session, script, shot }) {
      const { session: found } = await board.findSession(session);
      const ordered = await board.orderedScripts(session);
      const target = ordered[script - 1];
      if (!target)
        throw new Error(`Không có kịch bản #${script}. Bảng có ${ordered.length} kịch bản.`);
      const job = await video.jobFor(session, target.id);
      const planned = job?.shots[shot - 1];
      if (!job || !planned) {
        throw new Error(`#${script} có ${job?.shots.length ?? 0} cảnh trong dàn dựng.`);
      }
      const frame = frameFor(job, planned);
      const file = frame?.file
        ? await videoFile(join(mediaDir(found.seriesId, found.id), "videos"), target.id, frame.file)
        : frame?.materialFile
          ? childPathOrNull(materialDir(found.seriesId), frame.materialFile)
          : null;
      if (!file) throw new Error(`Cảnh ${shot} của #${script} chưa có khung hình.`);
      return {
        kind: "image",
        text: `#${script}, cảnh ${shot}`,
        ...(await smallPicture(file)),
      };
    },
  }),
];
