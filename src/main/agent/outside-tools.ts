import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeImage } from "electron";
import { z } from "zod";
import { type BalanceCheck, balanceDropUsd, balanceMismatch } from "../../shared/balance-check";
import { MAX_TARGET_SEC, MIN_TARGET_SEC } from "../../shared/board";
import { kindsMade } from "../../shared/cost/before-staging";
import { ceilingOfBudget, seriesPickedModels } from "../../shared/cost/budget";
import { formatCost } from "../../shared/credits";
import {
  AVAILABLE_FORMAT_KINDS,
  AVAILABLE_FORMATS,
  availableFormat,
  isSpeakerUnseen,
  pictureNeeded,
} from "../../shared/formats";
import {
  type Asset,
  type AssetKind,
  type Script,
  SERIES_ASSET_FIELD,
  type Series,
  type Session,
  type Workspace,
} from "../../shared/ipc";
import { AUTO_LABEL, KIND_LABEL, modelName, resolvedModels } from "../../shared/models";
import { NOTE_AREA_LABEL, type Note } from "../../shared/notes";
import {
  liveProductChoice,
  newScriptProductText,
  type ProductChoice,
} from "../../shared/product-mix";
import {
  effectiveMention,
  GUIDE_LINE_MAX,
  GUIDE_SLOT_LABEL,
  GUIDE_SLOTS,
  type GuideEdit,
  type GuideSlot,
  guideFromText,
  missingCast,
  PRODUCT_MENTION_LABEL,
  PRODUCT_MENTIONS,
  type SeriesGuide,
  seriesTargetSec,
  summaryLine,
} from "../../shared/series-guide";
import { placeFits, type SeriesPlaces, seriesPlaces } from "../../shared/series-place";
import { sessionSteps } from "../../shared/session-steps";
import { PERIODS, type Period, type UsageStats, usageStats } from "../../shared/usage-stats";
import { frameFor } from "../../shared/video-job";
import { voiceModel } from "../../shared/voice-models";
import { voiceTakesOf } from "../../shared/voice-takes";
import { readUsageData } from "../activity-export";
import * as board from "../board";
import { assetDir, videoFile } from "../media";
import { dataDir, materialDir, mediaDir } from "../paths";
import { childPathOrNull } from "../safe-path";
import { scriptsByNumber } from "../script-numbers";
import { saveNewSeries, saveSeriesChange } from "../series-actions";
import { startSession } from "../session-start";
import { getWorkspace, recordSessionWork, updateSession } from "../store";
import * as video from "../video/runner";
import { findOne, matches, SERIES_WORDS } from "./lookup";
import type { ToolTerms } from "./outside-policy";
import type { Priced } from "./quotes";
import { withItems } from "./series-items";

export type OutsideResult =
  | { kind: "text"; text: string }
  | { kind: "image"; text: string; data: string; mimeType: "image/jpeg" };

export interface OutsideTool extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly?: true;
  destructive?: true;
  price?(args: unknown): Promise<Priced>;
  execute(args: unknown, quoted?: Priced): Promise<OutsideResult>;
}

interface OutsideToolDef<S extends z.ZodRawShape> {
  name: string;
  description: string;
  shape: S;
  changes?: "adds" | "replaces";
  price?(args: z.infer<z.ZodObject<S>>): Promise<Priced>;
  run(args: z.infer<z.ZodObject<S>>, quoted?: Priced): Promise<string | OutsideResult>;
}

const parsedArgs = <S extends z.ZodRawShape>(shape: S, args: unknown) => {
  const parsed = z.object(shape).safeParse(args ?? {});
  if (!parsed.success) throw new Error("Tham số không hợp lệ");
  return parsed.data;
};

export const defineOutside = <S extends z.ZodRawShape>(def: OutsideToolDef<S>): OutsideTool => {
  const { price } = def;
  return {
    name: def.name,
    description: def.description,
    shape: def.shape,
    cost: price ? "spends" : "free",
    reach: "outside",
    ...(def.changes ? {} : { readOnly: true as const }),
    ...(def.changes === "replaces" ? { destructive: true as const } : {}),
    ...(price ? { price: (args: unknown) => price(parsedArgs(def.shape, args)) } : {}),
    async execute(args, quoted) {
      const result = await def.run(parsedArgs(def.shape, args), quoted);
      return typeof result === "string" ? { kind: "text", text: result } : result;
    },
  };
};

const define = defineOutside;

export const KIND_NAME: Record<AssetKind, string> = {
  character: "nhân vật",
  product: "sản phẩm",
  environment: "bối cảnh",
};

const KIND_ARG = { character: "character", product: "product", place: "environment" } as const;

const PICTURE_LONG_SIDE = 1024;
const PICTURE_QUALITY = 80;

const assetWords = {
  notFound: (ref: string) => `Thư viện không có "${ref}". Dùng list_library để xem.`,
  several: (ref: string, list: string) =>
    `Có nhiều mục Thư viện khớp "${ref}": ${list}. Dùng id hoặc @handle của mục cần dùng.`,
  line: (a: { id: string; name: string; handle?: string }) =>
    `${a.name} (@${a.handle}, id ${a.id})`,
};

function seriesArg(ws: Readonly<Workspace>, ref: string): Series {
  return findOne(ws.series, ref, SERIES_WORDS);
}

export function assetArg(ws: Readonly<Workspace>, ref: string, kind?: AssetKind): Asset {
  const ofKind = kind ? ws.assets.filter((a) => a.kind === kind) : ws.assets;
  if (kind && !matches(ofKind, ref).length) {
    const [elsewhere, ...more] = matches(
      ws.assets.filter((a) => a.kind !== kind),
      ref,
    );
    if (elsewhere && !more.length) {
      throw new Error(
        `${elsewhere.name} là ${KIND_NAME[elsewhere.kind]}, không phải ${KIND_NAME[kind]}.`,
      );
    }
  }
  return findOne(ofKind, ref, assetWords);
}

const castText = ({ min, max }: { min: number; max: number }) =>
  min === max ? `${min} nhân vật` : `${min} đến ${max} nhân vật`;

const FORMATS_TEXT = AVAILABLE_FORMATS.map(
  (f) =>
    `${f.kind} là ${f.title} (${castText(f.cast)}${f.speakerUnseen ? ", chỉ nghe giọng, không lên hình" : ""}): ${f.description.charAt(0).toLowerCase()}${f.description.slice(1).replace(/\.$/, "")}`,
).join("; ");

const SUMMARY_LENGTH = 160;

const shortLine = (text: string) =>
  text.length <= SUMMARY_LENGTH ? text : `${text.slice(0, SUMMARY_LENGTH).replace(/\s+\S*$/, "")}…`;

const assetLine = (a: Asset) => `- ${a.name} (@${a.handle}, id ${a.id})`;

export const libraryLine = (a: Asset) =>
  `${assetLine(a)} [${KIND_NAME[a.kind]}, ${a.images.length} ảnh]${a.voice ? ` Giọng: ${a.voice}` : ""}`;

const SLOT_TEXT = z.string().max(GUIDE_LINE_MAX);

const DIRECTION = z
  .object({
    people: SLOT_TEXT.optional(),
    story: SLOT_TEXT.optional(),
    tone: SLOT_TEXT.optional(),
    closing: SLOT_TEXT.optional(),
    look: SLOT_TEXT.optional(),
    never: SLOT_TEXT.optional(),
    other: SLOT_TEXT.optional(),
  })
  .describe(
    `Các mục định hướng, mỗi mục là toàn bộ nội dung của mục đó (tối đa ${GUIDE_LINE_MAX} ký tự): people (từng nhân vật là ai, tính cách, cách nói, xưng hô với nhau; không tả ngoại hình), story (mỗi video kể chuyện gì, theo trình tự nào), tone (giọng điệu, câu thoại mẫu chép nguyên văn), closing (câu kết lặp lại ở mọi video), look (hình ảnh và nhịp dựng), never (điều không được làm), other (yêu cầu khác)`,
  );

const PRODUCT_MENTION_ARG = z
  .enum(PRODUCT_MENTIONS)
  .describe(
    "Cách nhắc sản phẩm: none (không nhắc), natural (nhắc tự nhiên), closing (giới thiệu cuối video)",
  );

const TARGET_SECONDS_ARG = z
  .number()
  .int()
  .min(MIN_TARGET_SEC)
  .max(MAX_TARGET_SEC)
  .describe("Độ dài mặc định của video (giây)");

const NAME_ARG = z.string().trim().min(1);

const PRODUCT_CHOICE_ARG = z
  .string()
  .trim()
  .min(1)
  .describe(
    'Sản phẩm cho kịch bản mới: @handle hoặc tên sản phẩm; "chia đều" để chia đều các sản phẩm của series; "không" để kịch bản mới không có sản phẩm',
  );

function productChoiceArg(ws: Readonly<Workspace>, ref: string): ProductChoice | null {
  const word = ref.trim().toLowerCase();
  if (word === "chia đều" || word === "chia deu") return null;
  if (word === "không" || word === "khong" || word === "none") return "none";
  return { productId: assetArg(ws, ref, "product").id };
}

function productChoiceValue(ws: Readonly<Workspace>, series: Series): string {
  const choice = liveProductChoice(series);
  if (!choice) return "chia đều";
  if (choice === "none") return "không";
  const product = ws.assets.find((a) => a.id === choice.productId);
  return product ? `@${product.handle}` : "chia đều";
}

const ITEMS_ARG = (what: string) =>
  z.array(z.string().min(1)).describe(`${what}: id, @handle hoặc tên từ list_library`);

const stagedPlacesOf = (places: SeriesPlaces) =>
  places.pool ?? (places.reference ? [places.reference] : []);

const placesNarrowed = (before: SeriesPlaces, after: SeriesPlaces) =>
  stagedPlacesOf(before).some((id) => !placeFits(id, after));

const onOff = (on: boolean | undefined) => (on ? "bật" : "tắt");

const afterChange = (placesChanged: boolean) =>
  placesChanged
    ? "Video đã xong và video đang tạo giữ bối cảnh cũ. Video đã dàn dựng mà chưa tạo cần dàn dựng lại (stage_scripts) rồi mới tạo được."
    : "Video đã xong, kịch bản và dàn dựng đã có không đổi. Video tạo sau theo series mới.";

function libraryItems(ws: Readonly<Workspace>, refs: readonly string[], kind?: AssetKind): Asset[] {
  const found = new Map<string, Asset>();
  for (const ref of refs) {
    const asset = assetArg(ws, ref, kind);
    found.set(asset.id, asset);
  }
  return [...found.values()];
}

function guideEdit(
  direction: Partial<Record<GuideSlot, string>> | undefined,
  productMention: SeriesGuide["productMention"] | undefined,
  targetSec: number | undefined,
): GuideEdit | null {
  const lines = Object.fromEntries(
    Object.entries(direction ?? {}).filter(([, text]) => text !== undefined),
  ) as Partial<Record<GuideSlot, string>>;
  const edit: GuideEdit = {
    ...(Object.keys(lines).length ? { lines } : {}),
    ...(productMention ? { productMention } : {}),
    ...(targetSec ? { targetSec } : {}),
  };
  return Object.keys(edit).length ? edit : null;
}

const guideOf = (series: Series) => series.guide ?? guideFromText(series.guidance);

const namesOf = (ws: Workspace, ids: readonly string[]) =>
  ids.map((id) => `${ws.assets.find((a) => a.id === id)?.name ?? "?"} (id ${id})`).join(", ") ||
  "(không có)";

function directionLines(series: Series): string {
  if (!series.guide) return series.guidance.trim() || "(chưa có)";
  const lines = GUIDE_SLOTS.flatMap((slot) => {
    const text = series.guide?.lines[slot]?.text.trim();
    return text ? [`- ${slot} (${GUIDE_SLOT_LABEL[slot]}): ${text}`] : [];
  });
  return lines.join("\n") || "(chưa có)";
}

function leftInApp(ws: Workspace, series: Series): string[] {
  const left: string[] = [];
  if (series.guide && !series.guide.confirmedAt) {
    left.push("Người dùng xem định hướng trên trang series rồi bấm “Xác nhận”.");
  }
  const missing = missingCast(series.guide, series.characterIds.length);
  if (missing) {
    left.push(
      `Định hướng có ${series.guide?.castMentioned} nhân vật, series mới chọn ${series.characterIds.length}: còn thiếu ${missing} nhân vật (create_library_item rồi update_series add).`,
    );
  }
  const chosen = [...series.characterIds, ...series.productIds];
  const unpictured = ws.assets.filter(
    (a) =>
      chosen.includes(a.id) &&
      !a.images.length &&
      (a.kind === "character" || a.kind === "product") &&
      pictureNeeded(a.kind, series.format),
  );
  for (const asset of unpictured) {
    left.push(
      asset.kind === "product"
        ? `${asset.name} chưa có ảnh: người dùng thêm ảnh sản phẩm trong Thư viện.`
        : `${asset.name} chưa có ảnh (make_library_picture).`,
    );
  }
  return left;
}

async function seriesText(seriesId: string): Promise<string> {
  const ws = await getWorkspace();
  const series = seriesArg(ws, seriesId);
  const pick = (ids: string[]) => ids.flatMap((id) => ws.assets.find((a) => a.id === id) ?? []);
  const characters = pick(series.characterIds).map(
    (a) => `${assetLine(a)}${a.voice ? `\n  Giọng: ${a.voice}` : ""}`,
  );
  const products = pick(series.productIds).map(assetLine);
  const places = pick(series.environmentIds).map(assetLine);
  const notes = notesText(series.notes);
  const bookends = [series.bookends?.intro && "intro", series.bookends?.outro && "outro"].filter(
    Boolean,
  );
  const left = leftInApp(ws, series);
  const format = availableFormat(series.format);
  return [
    `Series ${series.name} (id ${series.id})`,
    format ? `Thể loại: ${format.title} (${format.kind})` : "",
    `Định hướng${series.guide && !series.guide.confirmedAt ? " (chờ người dùng xác nhận)" : ""}:\n${directionLines(series)}`,
    `Độ dài mặc định: ${seriesTargetSec(series)} giây`,
    `Cách nhắc sản phẩm: ${PRODUCT_MENTION_LABEL[effectiveMention(series.guide, series.productIds.length)]}`,
    `Sản phẩm cho kịch bản mới: ${newScriptProductText(
      series,
      ws.assets.filter((a) => a.kind === "product"),
    )}`,
    `Nhân vật:\n${characters.join("\n") || "(chưa có)"}`,
    `Sản phẩm:\n${products.join("\n") || "(chưa có)"}`,
    `Bối cảnh:\n${places.join("\n") || "(chưa có)"}`,
    `AI thêm bối cảnh theo kịch bản: ${onOff(series.inventPlaces)}`,
    `Mô hình:\n${modelsText(series)}`,
    bookends.length ? `Có ${bookends.join(" và ")} (chỉ đặt được trong M5 Studio).` : "",
    notes ? `Ghi nhớ của series:\n${notes}` : "",
    left.length ? `Còn phải làm:\n${left.map((l) => `- ${l}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function changeLines(ws: Workspace, before: Series, after: Series): string[] {
  const lines: string[] = [];
  if (before.name !== after.name) lines.push(`Tên: trước "${before.name}"`);
  const was = guideOf(before);
  const now = guideOf(after);
  for (const slot of GUIDE_SLOTS) {
    const old = was.lines[slot]?.text ?? "";
    if (old !== (now.lines[slot]?.text ?? "")) {
      lines.push(`Định hướng ${slot}: trước ${old ? `"${old}"` : "(trống)"}`);
    }
  }
  if (was.productMention !== now.productMention) {
    lines.push(`Cách nhắc sản phẩm: trước ${was.productMention}`);
  }
  if (was.targetSec !== now.targetSec) lines.push(`Độ dài: trước ${was.targetSec} giây`);
  if (Boolean(before.inventPlaces) !== Boolean(after.inventPlaces)) {
    lines.push(`AI thêm bối cảnh theo kịch bản: trước ${onOff(before.inventPlaces)}`);
  }
  const choiceBefore = productChoiceValue(ws, before);
  if (choiceBefore !== productChoiceValue(ws, after)) {
    lines.push(`Sản phẩm cho kịch bản mới: trước "${choiceBefore}"`);
  }
  for (const [kind, field] of Object.entries(SERIES_ASSET_FIELD) as [
    AssetKind,
    "characterIds" | "productIds" | "environmentIds",
  ][]) {
    if (before[field].join() !== after[field].join()) {
      lines.push(
        `${KIND_TITLE[kind]}: trước ${namesOf(ws, before[field])}; nay ${namesOf(ws, after[field])}`,
      );
    }
  }
  return lines;
}

const KIND_TITLE: Record<AssetKind, string> = {
  character: "Nhân vật",
  product: "Sản phẩm",
  environment: "Bối cảnh",
};

const notesText = (notes: Note[] | undefined) =>
  notes?.length ? notes.map((n) => `- (${NOTE_AREA_LABEL[n.area]}) ${n.text}`).join("\n") : "";

function modelsText(series: Series): string {
  const chosen = resolvedModels(seriesPickedModels(series));
  const kinds = kindsMade(!isSpeakerUnseen(series.format)).map((kind) => {
    const name = modelName(kind, chosen[kind]);
    const auto = series.budget ? `${AUTO_LABEL} theo ngân sách` : AUTO_LABEL;
    return `- ${KIND_LABEL[kind]}: ${series.models?.[kind] ? name : `${auto} (${name})`}`;
  });
  const budget = series.budget
    ? [
        `- Ngân sách mỗi video: ${formatCost(series.budget.usd)} (trần khi tạo ${formatCost(ceilingOfBudget(series.budget.usd))})`,
      ]
    : [];
  return [
    ...kinds,
    ...budget,
    "(đổi mô hình bằng set_models, ngân sách bằng set_budget, độ dài bằng update_series)",
  ].join("\n");
}

async function sessionLine(sessionId: string) {
  const { ws, session } = await board.findSession(sessionId);
  const scripts = (await board.getBoard(sessionId)).scripts;
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, j]));
  const series = ws.series.find((s) => s.id === session.seriesId);
  const steps = sessionSteps(session, scripts, jobs, seriesPlaces(series, ws.assets));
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
  const marks = [
    session.pinnedAt && "đã ghim",
    session.doneAt && "đã xong",
    session.archivedAt && "đã lưu trữ",
    session.settings?.autoFixPictures && "tự sửa ảnh",
  ]
    .filter(Boolean)
    .map((mark) => ` [${mark}]`)
    .join("");
  return `- ${session.name || "(chưa đặt tên)"} (id ${session.id}, tạo ${session.createdAt.slice(0, 10)})${marks}: ${state}`;
}

const yesNo = (value: unknown) => (value ? "có" : "không");

function sessionChangeLines(before: Session, after: Session): string[] {
  return [
    before.name !== after.name ? `Tên: trước "${before.name}"` : "",
    Boolean(before.pinnedAt) !== Boolean(after.pinnedAt)
      ? `Ghim: trước ${yesNo(before.pinnedAt)}`
      : "",
    Boolean(before.doneAt) !== Boolean(after.doneAt)
      ? `Đã xong: trước ${yesNo(before.doneAt)}`
      : "",
    Boolean(before.settings?.autoFixPictures) !== Boolean(after.settings?.autoFixPictures)
      ? `Tự sửa ảnh: trước ${before.settings?.autoFixPictures ? "bật" : "tắt"}`
      : "",
  ].filter(Boolean);
}

function voiceTakesText(asset: Readonly<Asset>): string {
  const { takes, inUse } = voiceTakesOf(asset);
  if (!takes.length) return asset.kind === "character" ? "Giọng mẫu: chưa có (make_voice)" : "";
  const lines = takes.map((t, i) => {
    const from = t.source === "upload" ? "tải lên" : t.model ? voiceModel(t.model).name : "?";
    return `${i + 1}. ${from}${t.file === inUse ? " (đang dùng)" : ""}`;
  });
  return `Giọng mẫu: ${lines.join("; ")}`;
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

const USAGE_PERIOD_TEXT: Record<Period, string> = {
  "7d": "7 ngày qua",
  "30d": "30 ngày qua",
  all: "từ trước đến nay",
};

function usageText(stats: UsageStats, period: Period): string {
  const wastedShare =
    stats.wastedShare === null ? "" : ` (${Math.round(stats.wastedShare * 100)}%)`;
  return [
    `Chi phí ${USAGE_PERIOD_TEXT[period]}: ${formatCost(stats.totalUsd)}`,
    `Video hoàn thành: ${stats.finishedVideos}`,
    `Mỗi video hoàn thành: ${stats.perVideoUsd === null ? "chưa có" : formatCost(stats.perVideoUsd)}`,
    `Làm lại và bỏ dở: ${formatCost(stats.wastedUsd)}${wastedShare}`,
    `Tiết kiệm nhờ tư liệu: ${
      stats.reusedItems === 0
        ? "chưa có"
        : `${formatCost(stats.reuseSavedUsd)} (${stats.reusedItems} lần)`
    }`,
  ].join("\n");
}

function balanceCheckText(check: BalanceCheck | null): string {
  if (!check) return "Kiểm tra số dư gần nhất: chưa có";
  const verdict = balanceMismatch(check) ? "không khớp" : "khớp";
  return `Kiểm tra số dư gần nhất (${check.startedAt} đến ${check.endedAt}): số dư từ ${formatCost(check.beforeUsd)} còn ${formatCost(check.afterUsd)}, giảm ${formatCost(balanceDropUsd(check))}; ứng dụng ghi ${formatCost(check.recordedUsd)}; ${verdict}`;
}

export const OUTSIDE_TOOLS: readonly OutsideTool[] = [
  define({
    name: "list_series",
    description:
      "Danh sách series trong M5 Studio: id, tên, thể loại, một dòng định hướng, số phiên làm việc. Bắt đầu từ đây.",
    shape: {},
    async run() {
      const ws = await getWorkspace();
      if (!ws.series.length) return "Chưa có series nào.";
      return ws.series
        .map((s) => {
          const sessions = ws.sessions.filter((x) => x.seriesId === s.id && !x.archivedAt).length;
          const direction = shortLine(summaryLine(s));
          const format = availableFormat(s.format);
          return `- ${s.name} (id ${s.id})${format ? `, ${format.title}` : ""}: ${sessions} phiên làm việc${direction ? `. ${direction}` : ""}`;
        })
        .join("\n");
    },
  }),

  define({
    name: "read_series",
    description:
      "Đọc đầy đủ một series như người dùng thấy: thể loại, định hướng theo từng mục (people, story, tone, closing, look, never, other), độ dài mặc định, cách nhắc sản phẩm, nhân vật (kèm giọng), sản phẩm, bối cảnh (và AI có thêm bối cảnh theo kịch bản không), mô hình, ghi nhớ và việc còn phải làm trong M5 Studio. series là id hoặc tên.",
    shape: { series: z.string().min(1) },
    run: ({ series }) => seriesText(series),
  }),

  define({
    name: "create_series",
    description: `Tạo series mới. Nhân vật, sản phẩm, bối cảnh chọn từ Thư viện (list_library); nhân vật và bối cảnh chưa có thì tạo trước bằng create_library_item. Định hướng chờ người dùng xác nhận trong M5 Studio. Mô hình để Tự động. budget_usd (tùy chọn) là ngân sách mỗi video, như set_budget: chỉ số tiền; Tự động chọn mô hình tốt nhất vừa ngân sách. target_seconds đi cùng phải vừa ngân sách, không vừa thì bị từ chối kèm giá: báo người dùng, không tự đổi số. Bỏ trống target_seconds thì giữ độ dài mặc định, kể cả khi vượt ngân sách: xem giá mỗi video và cách sửa bằng read_prices. Chỉ đặt khi người dùng nêu số tiền; đổi hay bỏ sau bằng set_budget. Nếu định hướng cần nhân vật chưa có trong Thư viện, ghi họ vào direction.people và đặt characters_described là tổng số nhân vật có lời thoại: ứng dụng nhắc người dùng tạo nốt. Thể loại (format): ${FORMATS_TEXT}. Trả về series như read_series, kèm việc còn lại.`,
    shape: {
      name: z.string().optional().describe("Tên series; bỏ trống thì đặt tên mặc định"),
      format: z
        .enum(AVAILABLE_FORMAT_KINDS)
        .optional()
        .describe("Thể loại video; bỏ trống thì không theo thể loại nào"),
      direction: DIRECTION.optional(),
      product_mention: PRODUCT_MENTION_ARG.optional(),
      target_seconds: TARGET_SECONDS_ARG.optional(),
      budget_usd: z.number().positive().max(100).optional().describe("Ngân sách mỗi video (USD)"),
      characters: ITEMS_ARG("Nhân vật").optional(),
      products: ITEMS_ARG("Sản phẩm").optional(),
      places: ITEMS_ARG("Bối cảnh").optional(),
      characters_described: z
        .number()
        .int()
        .min(0)
        .max(10)
        .optional()
        .describe(
          "Số nhân vật có lời thoại mà định hướng mô tả, kể cả nhân vật chưa có trong Thư viện",
        ),
    },
    changes: "adds",
    async run(args) {
      const edit = guideEdit(args.direction, args.product_mention, args.target_seconds);
      const series = await saveNewSeries(
        (ws) => {
          const ids = (refs: string[] | undefined, kind: AssetKind) =>
            libraryItems(ws, refs ?? [], kind).map((a) => a.id);
          return {
            name: args.name ?? "",
            guidance: "",
            ...(args.format ? { format: args.format } : {}),
            characterIds: ids(args.characters, "character"),
            productIds: ids(args.products, "product"),
            environmentIds: ids(args.places, "environment"),
          };
        },
        edit || args.characters_described
          ? {
              edit: edit ?? {},
              ...(args.characters_described ? { castMentioned: args.characters_described } : {}),
            }
          : undefined,
        args.budget_usd === undefined
          ? undefined
          : {
              usd: args.budget_usd,
              ...(args.target_seconds === undefined ? {} : { seconds: args.target_seconds }),
            },
      );
      return `Đã tạo series. Người dùng thấy ngay trong M5 Studio.\n\n${await seriesText(series.id)}`;
    },
  }),

  define({
    name: "update_series",
    description:
      "Sửa một series: tên, các mục định hướng (text rỗng là bỏ mục đó; mục không gửi giữ nguyên), cách nhắc sản phẩm, độ dài mặc định, thêm hoặc bỏ nhân vật, sản phẩm, bối cảnh từ Thư viện (add, remove; loại tự nhận theo mục), sản phẩm cho kịch bản mới (product_choice: cùng cài đặt với nút Sản phẩm ở ô nhập yêu cầu trong ứng dụng; chỉ đổi khi người dùng yêu cầu), AI thêm bối cảnh theo kịch bản (invent_places). Video đã xong, kịch bản và dàn dựng đã có không đổi. Video đang tạo giữ bối cảnh của nó. Kết quả ghi giá trị trước khi sửa: báo người dùng, và gọi lại với giá trị đó nếu người dùng muốn đổi lại. Người dùng cũng sửa lại được ở trang series.",
    shape: {
      series: z.string().min(1).describe("id hoặc tên series"),
      name: NAME_ARG.optional().describe("Tên mới"),
      direction: DIRECTION.optional(),
      product_mention: PRODUCT_MENTION_ARG.optional(),
      target_seconds: TARGET_SECONDS_ARG.optional(),
      add: ITEMS_ARG("Mục Thư viện thêm vào series").optional(),
      remove: ITEMS_ARG("Mục Thư viện bỏ khỏi series").optional(),
      product_choice: PRODUCT_CHOICE_ARG.optional(),
      invent_places: z
        .boolean()
        .optional()
        .describe(
          "AI thêm bối cảnh theo kịch bản: khi dàn dựng, AI chọn bối cảnh hợp với từng kịch bản trong các bối cảnh của series, hoặc thêm một bối cảnh mới cùng phong cách vào Thư viện và series. Ảnh của bối cảnh mới được tạo ở bước Video và tính vào giá video. Series cần một bối cảnh có ảnh làm mẫu.",
        ),
    },
    changes: "replaces",
    async run(args) {
      const target = seriesArg(await getWorkspace(), args.series);
      const edit = guideEdit(args.direction, args.product_mention, args.target_seconds);
      const touchesItems = Boolean(args.add?.length || args.remove?.length);
      if (
        !args.name &&
        !edit &&
        !touchesItems &&
        args.product_choice === undefined &&
        args.invent_places === undefined
      ) {
        throw new Error("Chưa có gì để sửa.");
      }
      const seen: { before?: Series; assets?: Workspace["assets"] } = {};
      const saved = await saveSeriesChange(target.id, async (current, ws) => {
        seen.before = current;
        seen.assets = ws.assets;
        const add = libraryItems(ws, args.add ?? []);
        const remove = libraryItems(ws, args.remove ?? []);
        const both = add.find((a) => remove.some((r) => r.id === a.id));
        if (both) throw new Error(`${both.name} vừa thêm vừa bỏ.`);
        const items = withItems(current, add, remove);
        return {
          ...(args.name ? { name: args.name } : {}),
          ...(edit ? { guide: edit } : {}),
          ...items,
          ...(args.product_choice !== undefined
            ? { productChoice: productChoiceArg(ws, args.product_choice) }
            : {}),
          ...(args.invent_places !== undefined ? { inventPlaces: args.invent_places } : {}),
        };
      });
      const { before } = seen;
      const changed = before ? changeLines(await getWorkspace(), before, saved) : [];
      if (!before || !changed.length) {
        return `Series ${saved.name} đã đúng như vậy, không có gì đổi.`;
      }
      const placesChanged = placesNarrowed(
        seriesPlaces(before, seen.assets ?? []),
        seriesPlaces(saved, seen.assets ?? []),
      );
      return `Đã sửa series ${saved.name}. Người dùng đổi lại được ở trang series.\n${afterChange(placesChanged)}\nTrước khi sửa:\n${changed.map((l) => `- ${l}`).join("\n")}`;
    },
  }),

  define({
    name: "create_session",
    description:
      "Tạo phiên làm việc mới, trống, trong một series. Sau đó thêm kịch bản bằng add_script hoặc add_scripts với session là id trả về.",
    shape: {
      series: z.string().min(1).describe("id hoặc tên series"),
      name: z.string().optional().describe("Tên phiên; bỏ trống thì đặt theo ngày"),
    },
    changes: "adds",
    async run(args) {
      const series = seriesArg(await getWorkspace(), args.series);
      const session = await startSession({
        seriesId: series.id,
        ...(args.name ? { name: args.name } : {}),
      });
      return `Đã tạo phiên làm việc ${session.name} (id ${session.id}) trong series ${series.name}. Người dùng thấy ngay trong M5 Studio.`;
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
    name: "update_session",
    description:
      "Sửa một phiên làm việc như ở thanh bên của M5 Studio: đổi tên, ghim hoặc bỏ ghim, done: true đánh dấu xong (phiên chuyển vào Đã xong, bỏ ghim, không xóa gì), done: false mở lại. Làm tiếp trong phiên cũng tự mở lại. auto_fix_pictures là công tắc Tự sửa ảnh ở bước Video (list_sessions ghi [tự sửa ảnh] khi bật). Kết quả ghi giá trị trước khi sửa: báo người dùng, và gọi lại với giá trị đó nếu người dùng muốn đổi lại.",
    shape: {
      session: z.string().min(1).describe("id phiên (list_sessions)"),
      name: NAME_ARG.optional().describe("Tên mới"),
      pinned: z.boolean().optional(),
      done: z.boolean().optional().describe("true: đánh dấu xong; false: mở lại"),
      auto_fix_pictures: z
        .boolean()
        .optional()
        .describe(
          "true: bật Tự sửa ảnh, mỗi ảnh cảnh bị đánh dấu được tự làm lại một lần và mỗi lần làm lại tốn thêm tiền một ảnh; áp dụng cả cho video đang tạo. false (mặc định): ảnh bị đánh dấu được giữ kèm ghi chú, người dùng tự quyết",
        ),
    },
    changes: "replaces",
    async run(args) {
      if (
        args.name === undefined &&
        args.pinned === undefined &&
        args.done === undefined &&
        args.auto_fix_pictures === undefined
      ) {
        throw new Error("Chưa có gì để sửa.");
      }
      const { session: before } = await board.findSession(args.session);
      if (args.pinned && args.done) throw new Error("Phiên đã xong thì không ghim được.");
      if (args.pinned && before.archivedAt) {
        throw new Error(
          "Phiên đã lưu trữ thì không ghim được. Người dùng khôi phục trong M5 Studio.",
        );
      }
      if (args.done === undefined) await recordSessionWork(before.id);
      const after = await updateSession({
        id: before.id,
        ...(args.name ? { name: args.name } : {}),
        ...(args.pinned === undefined ? {} : { pinned: args.pinned }),
        ...(args.done === undefined ? {} : { done: args.done }),
        ...(args.auto_fix_pictures === undefined
          ? {}
          : { settings: { autoFixPictures: args.auto_fix_pictures ? true : null } }),
      });
      const changed = sessionChangeLines(before, after);
      if (!changed.length) return `Phiên ${after.name} đã đúng như vậy, không có gì đổi.`;
      return `Đã sửa phiên ${after.name}. Người dùng thấy ngay trong M5 Studio.\nTrước khi sửa:\n${changed.map((l) => `- ${l}`).join("\n")}`;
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
      return assets.map(libraryLine).join("\n");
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
        voiceTakesText(asset),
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
      const [target] = scriptsByNumber(ordered, [script]) as [Script];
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

  define({
    name: "read_usage",
    description:
      "Mức sử dụng như tab Thống kê trong Cài đặt: tổng chi phí, số video hoàn thành, chi phí mỗi video hoàn thành, tiền làm lại và bỏ dở, tiền tiết kiệm nhờ dùng lại tư liệu, và lần kiểm tra số dư gần nhất (số dư thật giảm bao nhiêu so với số ứng dụng ghi trong một lần tạo). period: 7d, 30d (mặc định) hoặc all. Chỉ đọc, miễn phí.",
    shape: { period: z.enum(PERIODS).default("30d") },
    async run(args) {
      const data = await readUsageData(dataDir(), await getWorkspace());
      return [
        usageText(usageStats(data, args.period, new Date()), args.period),
        balanceCheckText(data.balanceCheck),
      ].join("\n");
    },
  }),
];
