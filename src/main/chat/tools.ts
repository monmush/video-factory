import { appendFile, readFile } from "node:fs/promises";
import { z } from "zod";
import { PACKED_NO_FIX } from "../../shared/archive";
import {
  clampTarget,
  MAX_SCRIPT_LINES,
  MAX_TARGET_SEC,
  MIN_TARGET_SEC,
  numberIn,
  scriptNumber,
} from "../../shared/board";
import { kindsMade } from "../../shared/cost/before-staging";
import { ceilingOfBudget, fitsBudget, seriesPickedModels } from "../../shared/cost/budget";
import {
  fitsByStagingAgain,
  priceWithSpentUsd,
  waitsForBudgetChoice,
} from "../../shared/cost/budget-batch";
import { withCeilingFromBudget } from "../../shared/cost/budget-start";
import { ceilingWait, committedUsd } from "../../shared/cost/ceiling";
import { spentUsd } from "../../shared/cost/charges";
import {
  costToFinishUsd,
  holdPriceUsd,
  inFlightUsd,
  unknownPriceSteps,
} from "../../shared/cost/estimate";
import { placePictureToMake, placePictureUsd } from "../../shared/cost/place-picture-cost";
import { moneyText, paidSoFar } from "../../shared/cost/table";
import { formatCost } from "../../shared/credits";
import { directionAt } from "../../shared/direction";
import { failedUnpaid } from "../../shared/edit-in-place";
import { isSpeakerUnseen } from "../../shared/formats";
import type { Asset, ChatPart, Script, Series } from "../../shared/ipc";
import { applyLineChanges, type LineChange } from "../../shared/line-changes";
import { scenesText, waitingDrafts } from "../../shared/line-words";
import { type LeftOutWhy, orderOpen, unsettledIds, type VideoOrder } from "../../shared/make-order";
import { groupNote } from "../../shared/model-groups";
import {
  currentModelId,
  KIND_LABEL,
  MODEL_KIND_ORDER,
  MODEL_KINDS,
  type ModelChoice,
  type ModelKind,
  withModel,
} from "../../shared/models";
import { MAX_NOTES, NOTE_AREAS, type Note } from "../../shared/notes";
import {
  fasterThanBrisk,
  lengthFit,
  scriptPace,
  scriptSeconds,
  scriptTargetSec,
} from "../../shared/pace";
import { makingVideo } from "../../shared/paid-work";
import { missingProductProblem, mixProblem } from "../../shared/product-mix";
import { type Blocker, committedIds, type ReadyCheck, readyCheck } from "../../shared/ready-check";
import { refusedLineRefusal, refusedLines } from "../../shared/refused-words";
import { MERGE_WISH } from "../../shared/scene-actions";
import {
  directionText,
  GUIDE_LINE_MAX,
  GUIDE_SLOTS,
  type GuideEdit,
  PRODUCT_MENTIONS,
  seriesTargetSec,
} from "../../shared/series-guide";
import {
  PLACE_GONE,
  placeNeededButGone,
  type SeriesPlaces,
  seriesPlaces,
  stagedWithoutPlace,
} from "../../shared/series-place";
import type { PlannedShot } from "../../shared/shot-plan";
import {
  OUTDATED_TEXT,
  type OutdatedReason,
  readyToMake,
  type StagingStatus,
  stageable,
} from "../../shared/staging-status";
import {
  canFix,
  type FixChange,
  lineWordsDraftable,
  refusedLinesRewordable,
} from "../../shared/video-fix";
import {
  doneShots,
  followSeriesModels,
  frameFor,
  frameProducts,
  isGenerated,
  jobPhase,
  onlyRefusedLinesLeft,
  stopsForPreview,
  type VideoJob,
  waitLine,
} from "../../shared/video-job";
import { findOne, SERIES_WORDS } from "../agent/lookup";
import {
  inChat,
  outsideError,
  type ToolCost,
  type ToolReach,
  type ToolTerms,
} from "../agent/outside-policy";
import { quotedReservation } from "../agent/outside-work";
import { assertPlanHolds, type Priced } from "../agent/quotes";
import * as board from "../board";
import {
  batchBudget,
  budgetOf,
  budgetPrices,
  fitToBudget,
  modelsInEffectText,
  pricesText,
  seriesPricesText,
  setBudget,
  shortenScripts,
} from "../budget";
import { commitToVideos } from "../commit-videos";
import {
  assertNoOpenOrder,
  type OrderPlan,
  orderVideos,
  planOrder,
  stopOrder,
} from "../make-order";
import { dataFile } from "../paths";
import { setProduct } from "../product-change";
import { scriptsByNumber } from "../script-numbers";
import * as writer from "../script-writer";
import { saveSeriesChange } from "../series-actions";
import { getWorkspace, removeNote, saveNote, updateSession } from "../store";
import * as video from "../video/runner";
import { withUndo } from "../workspace-undo";
import { oneAtATime } from "./one-at-a-time";

export interface ToolHost {
  sessionId: string;
  log: board.TurnLog;
  label(text: string): void;
  offerChoices(question: string, options: string[]): void;
  proposeFix(fix: Omit<Extract<ChatPart, { type: "fix" }>, "type" | "id">): void;
  request: string;
  stopped: Promise<void>;
  outside: boolean;
  quoted?: Priced;
  notSpent?(usd: number): void;
}

const STOPPED = Symbol("stopped");

const unlessStopped = <T>(host: ToolHost, work: Promise<T>) =>
  Promise.race([work, host.stopped.then((): typeof STOPPED => STOPPED)]);

interface ToolDef<S extends z.ZodRawShape> {
  name: string;
  description: string;
  shape: S;
  pending: string;
  cost: ToolCost;
  needsOwnAi?: true;
  reach?: ToolReach;
  readOnly?: true;
  destructive?: true;
  price?(args: z.infer<z.ZodObject<S>>, host: ToolHost): Promise<Priced>;
  run(args: z.infer<z.ZodObject<S>>, host: ToolHost): Promise<string>;
  withoutSession?(args: z.infer<z.ZodObject<S>>): Promise<string>;
}

export interface Tool extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  pending: string;
  readOnly?: true;
  destructive?: true;
  price?(args: unknown, host: ToolHost): Promise<Priced>;
  execute(args: unknown, host: ToolHost): Promise<string>;
  withoutSession?(args: unknown): Promise<string>;
}

const sessionChanges = oneAtATime();

const parsedArgs = <S extends z.ZodRawShape>(shape: S, args: unknown) => {
  const parsed = z.object(shape).safeParse(args ?? {});
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed;
};

const pricedBy =
  <S extends z.ZodRawShape>(shape: S, price: NonNullable<ToolDef<S>["price"]>) =>
  (args: unknown, host: ToolHost) =>
    price(parsedArgs(shape, args).data, host);

const define = <S extends z.ZodRawShape>(def: ToolDef<S>): Tool => ({
  name: def.name,
  description: def.description,
  shape: def.shape,
  pending: def.pending,
  cost: def.cost,
  ...(def.needsOwnAi ? { needsOwnAi: def.needsOwnAi } : {}),
  ...(def.reach ? { reach: def.reach } : {}),
  ...(def.readOnly ? { readOnly: def.readOnly } : {}),
  ...(def.destructive ? { destructive: def.destructive } : {}),
  ...(def.price ? { price: pricedBy(def.shape, def.price) } : {}),
  ...(def.withoutSession
    ? {
        withoutSession: (args: unknown) =>
          (def.withoutSession as NonNullable<typeof def.withoutSession>)(
            parsedArgs(def.shape, args).data,
          ),
      }
    : {}),
  async execute(args, host) {
    const parsed = parsedArgs(def.shape, args);
    if (def.readOnly) return def.run(parsed.data, host);
    return sessionChanges(
      host.sessionId,
      () => withUndo(host.sessionId, host.log, () => def.run(parsed.data, host)),
      host.stopped,
    );
  },
});

const seconds = (s: Pick<Script, "lines" | "brief">, fallbackSec: number) =>
  Math.round(scriptSeconds(s, fallbackSec));

const FASTER_TO_FIT = " Nhân vật nói nhanh hơn một chút để vừa độ dài.";
const LONG_EVEN_AT_FASTEST =
  " Dài hơn mục tiêu dù nhân vật đã nói nhanh nhất. Không tự cắt lời: báo người dùng độ dài này và hỏi có muốn rút lời không, trừ khi họ đã yêu cầu rút ngắn.";
const SHORTER_THAN_TARGET =
  " Ngắn hơn mục tiêu; không cần viết thêm nếu người dùng chỉ yêu cầu sửa câu.";

function lengthLine(s: Pick<Script, "lines" | "brief">, fallbackSec: number): string {
  const goal = scriptTargetSec(s, fallbackSec);
  const secs = seconds(s, fallbackSec);
  const fit = lengthFit(scriptSeconds(s, fallbackSec), goal);
  const note =
    fit === "long"
      ? LONG_EVEN_AT_FASTEST
      : fit === "short"
        ? SHORTER_THAN_TARGET
        : fasterThanBrisk(scriptPace(s, fallbackSec))
          ? FASTER_TO_FIT
          : "";
  return `Độ dài ~${secs} giây (mục tiêu ${goal}).${note}`;
}

const list = (numbers: number[]) => numbers.map((n) => `#${n}`).join(", ");

async function pick(sessionId: string, numbers: number[]) {
  const ordered = await board.orderedScripts(sessionId);
  return { ordered, scripts: scriptsByNumber(ordered, numbers) };
}

const numberOf = numberIn;

const key = (s: string) => s.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();
const named = (assets: Asset[], name: string) =>
  assets.find((a) => key(a.name) === key(name) || key(a.handle) === key(name));

function productArg(assets: Asset[], value: string): Asset | null {
  if (/^(không|khong|none|-)?$/i.test(key(value))) return null;
  const product = named(
    assets.filter((a) => a.kind === "product"),
    value,
  );
  if (!product) {
    const names = assets.filter((a) => a.kind === "product").map((a) => `@${a.handle}`);
    throw new Error(
      `Không có sản phẩm "${value}". Thư viện có: ${names.join(", ") || "(chưa có)"}.`,
    );
  }
  return product;
}

const STATUS: Record<VideoJob["status"], string> = {
  idle: "chưa bắt đầu",
  waiting: "đang chờ tới lượt (chưa sửa được)",
  running: "đang tạo (chưa sửa được)",
  stopped: "đã dừng giữa chừng (người dùng bấm tạo tiếp trước khi sửa)",
  failed: "bị lỗi giữa chừng (người dùng bấm tạo tiếp trước khi sửa)",
  review:
    "đang chờ người dùng nghe và xem các cảnh chính trước khi quay (sửa khung hình lúc này rất rẻ)",
  done: "xong",
};

interface Staging {
  status: StagingStatus;
  reasons: OutdatedReason[];
}

function stagingLine({ status, reasons }: Staging): string {
  switch (status) {
    case "none":
      return "Chưa có dàn dựng. Chỉ dàn dựng khi người dùng yêu cầu (stage_scripts).";
    case "staging":
      return "Đang dàn dựng.";
    case "failed":
      return "Lần dàn dựng trước bị lỗi; dàn dựng lại khi người dùng yêu cầu (stage_scripts).";
    case "outdated":
      return `Dàn dựng cũ: ${reasons
        .map((r) => OUTDATED_TEXT[r].toLocaleLowerCase("vi"))
        .join(", ")}. Chưa tạo video được cho đến khi người dùng cập nhật (stage_scripts).`;
    default:
      return "";
  }
}

function placeLine(job: VideoJob, assets: Asset[]): string {
  const place = job.useEnvironment ? assets.find((a) => a.id === job.placeId) : undefined;
  if (!place) return "";
  const waiting = placePictureToMake(job) && !place.images.length;
  return `Bối cảnh: ${place.name}${waiting ? ` (bối cảnh mới, ảnh được tạo ở bước Video, khoảng ${formatCost(placePictureUsd())}, đã tính vào giá video)` : ""}`;
}

function describeVideo(
  number: number,
  job: VideoJob,
  assets: Asset[],
  staging: Staging,
  outside: boolean,
) {
  const name = (id: string | null | undefined) => assets.find((a) => a.id === id)?.name ?? "?";
  const stills = job.frames.map((f) => {
    const what =
      f.kind === "wide"
        ? "wide (toàn cảnh)"
        : f.kind === "character"
          ? `${name(f.characterId)}${(() => {
              const seat = job.plan?.seats.find((s) => s.characterId === f.characterId);
              return seat ? `, ngồi ${seat.side}, nhìn ${seat.looks}` : "";
            })()}`
          : f.kind === "product"
            ? isGenerated(job)
              ? `sản phẩm ${name(f.productId)} trong cảnh ${(f.shot ?? 0) + 1}`
              : `ảnh gốc sản phẩm ${name(f.productId)} (cảnh ${(f.shot ?? 0) + 1}; không tạo lại được)`
            : `cận cảnh của cảnh ${(f.shot ?? 0) + 1}`;
    const products = f.kind === "product" ? [] : frameProducts(job, f);
    const shows = products.length ? ` [có sản phẩm ${products.map(name).join(", ")}]` : "";
    const from = f.source === "look" ? " [giữ từ video trước của series]" : "";
    const check = f.check && !outside ? ` [kiểm tra tự động thấy: ${f.check}]` : "";
    return `- ${what}${shows}${from}${check}`;
  });
  const shots = job.shots.map((s) => {
    const who = s.characterId ? ` ${name(s.characterId)}` : "";
    const framing = s.framing ? ` (${s.framing})` : "";
    const product = s.productId ? ` [sản phẩm ${name(s.productId)}]` : "";
    const seconds =
      s.start !== undefined && s.end !== undefined ? ` ${(s.end - s.start).toFixed(1)}s` : "";
    const hold = s.hold ? ` [lặng ${s.hold}s sau lời]` : "";
    return `${s.index + 1}. ${s.kind}${who}${framing}${product}${seconds}${hold} — câu ${s.lineIndex + 1}: "${s.text}"${
      s.brief ? ` | người xem thấy: ${s.brief}` : ""
    }${s.visual && !outside ? ` | hình: ${s.visual}` : ""}${
      directionAt(job.direction, s.text)
        ? ` | ý người dùng: ${directionAt(job.direction, s.text)?.want}`
        : ""
    }`;
  });
  const whole = (job.direction ?? []).filter((d) => !d.words);
  return [
    `Video #${number}: ${STATUS[job.status]}; ${job.shots.length} cảnh; đã dùng ${moneyText(paidSoFar(job))}.`,
    stagingLine(staging),
    placeLine(job, assets),
    whole.length ? `Ý người dùng cho cả video:\n${whole.map((d) => `- ${d.want}`).join("\n")}` : "",
    job.previous?.final
      ? 'Có bản trước lần sửa gần nhất (người dùng tự bấm "Bản trước" để quay lại).'
      : "",
    `Lời thoại:\n${job.lines.map((l, i) => `${i + 1}. ${l.speaker}: ${l.text}`).join("\n")}`,
    refusedLines(job).length
      ? `Câu bị từ chối vì nội dung (lời này không được gửi lại; phải đổi lời trước khi thử lại: draft_line_words, rồi change_words${outside ? " của fix_video" : " của propose_video_fix"}):\n${refusedLines(
          job,
        )
          .map((r) => `câu ${r.line + 1}: ${r.words}`)
          .join("\n")}`
      : "",
    waitingDrafts(job).length
      ? `Lời mới đang chờ làm lại (video chưa đổi; người dùng giữ nút ở cảnh trong bước Video, hoặc change_words):\n${waitingDrafts(
          job,
        )
          .map((d) => `câu ${d.line + 1}: ${d.text}`)
          .join("\n")}`
      : "",
    stills.length ? `Khung hình:\n${stills.join("\n")}` : "",
    shots.length ? `Cảnh (thứ tự trong video):\n${shots.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function describePlan(job: VideoJob | null, staging: Staging): string {
  const line = stagingLine(staging);
  if (!job?.plan || staging.status === "staging" || stagedWithoutPlace(job)) return line;
  const rows = job.shots.map((s) => {
    const want = directionAt(job.direction, s.text)?.want;
    return `${s.index + 1}. ${s.brief ?? s.kind} — "${s.text}"${want ? ` [ý người dùng: ${want}]` : ""}`;
  });
  const whole = (job.direction ?? []).filter((d) => !d.words).map((d) => `- ${d.want}`);
  return [
    ...(line ? [line] : []),
    `Dàn dựng (${job.shots.length} cảnh; ${job.status === "idle" && spentUsd(job) === 0 ? "chưa tốn gì, sửa được bằng direct_video" : "video đã bắt đầu tạo"}):`,
    ...rows,
    ...(whole.length ? ["Ý người dùng cho cả video:", ...whole] : []),
  ].join("\n");
}

const shotShape = z.object({
  type: z.enum(["speaker", "listener", "wide", "detail"]),
  character: z.string().optional().describe("Tên nhân vật trên hình (speaker, listener)"),
  framing: z.enum(["medium_close", "close"]).optional(),
  text: z.string().min(1).describe("Nguyên văn phần lời thoại nghe trong cảnh này"),
  visual: z.string().describe("Tiếng Anh: một khoảnh khắc cụ thể trong khung hình"),
  product: z.string().optional().describe("Tên sản phẩm: cảnh cận của chính sản phẩm đó"),
  hold: z
    .number()
    .min(1)
    .max(2)
    .optional()
    .describe("Giây lặng sau lời (1–2), chỉ ở cảnh cuối của câu, để câu thoại kịp ngấm"),
});

const changeShape = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("redo_shot"),
    shot: z.number().int().min(1),
    visual: z.string().optional().describe("Tiếng Anh: chỉ khi cần đổi điều cảnh thể hiện"),
    note: z
      .string()
      .optional()
      .describe("Tiếng Anh, cho cảnh speaker: cần sửa gì ở lời nói (giọng, phát âm, miệng)"),
  }),
  z.object({
    op: z.literal("redo_still"),
    still: z.string().describe('"wide" hoặc tên nhân vật'),
    note: z.string().min(1).describe("Tiếng Anh: cần sửa gì trong khung hình"),
  }),
  z.object({
    op: z.literal("replace_line"),
    line: z.number().int().min(1),
    shots: z.array(shotShape).min(1).max(6),
  }),
  z.object({
    op: z.literal("change_words"),
    line: z.number().int().min(1).describe("Số câu thoại như read_video"),
    text: z
      .string()
      .min(1)
      .max(600)
      .describe("Nguyên văn cả câu mới: cùng người nói, cùng vị trí, chỉ đổi chữ"),
    note: z.string().optional().describe("Tiếng Anh, chỉ khi cần: điều cần sửa thêm ở cách nói"),
  }),
]);

function toChanges(
  input: z.infer<typeof changeShape>[],
  job: VideoJob,
  assets: Asset[],
  script: Script,
): FixChange[] {
  const cast = assets.filter((a) => job.lines.some((l) => l.characterId === a.id));
  const products = assets.filter((a) => script.productIds.includes(a.id));
  return input.map((change): FixChange => {
    if (change.op === "redo_shot") {
      return {
        op: "redo_shot",
        shot: change.shot - 1,
        visual: change.visual,
        ...(change.note ? { note: change.note } : {}),
      };
    }
    if (change.op === "redo_still") {
      if (key(change.still) === "wide")
        return { op: "redo_still", frame: "wide", note: change.note };
      const character = named(cast, change.still);
      if (!character) throw new Error(`Không có nhân vật "${change.still}" trong video này`);
      return { op: "redo_still", frame: `character:${character.id}`, note: change.note };
    }
    if (change.op === "change_words") {
      const note = change.note?.trim();
      return {
        op: "change_words",
        line: change.line - 1,
        text: change.text.replace(/\s+/g, " ").trim(),
        ...(note ? { note } : {}),
      };
    }
    const line = change.line - 1;
    const shots = change.shots.map((s): PlannedShot => {
      const onScreen = s.type === "speaker" || s.type === "listener";
      const character = onScreen
        ? s.type === "speaker" && !s.character
          ? cast.find((a) => a.id === job.lines[line]?.characterId)
          : named(cast, s.character ?? "")
        : undefined;
      if (onScreen && !character)
        throw new Error(`Không có nhân vật "${s.character}" trong video này`);
      const product = s.type === "detail" && s.product ? named(products, s.product) : undefined;
      if (s.type === "detail" && s.product && !product) {
        throw new Error(`Kịch bản này không có sản phẩm "${s.product}"`);
      }
      return {
        kind: s.type,
        characterId: character?.id ?? null,
        framing: onScreen ? (s.framing ?? "medium_close") : null,
        line,
        text: s.text.replace(/\s+/g, " ").trim(),
        visual: s.visual.trim(),
        productId: product?.id ?? null,
        why: "operator feedback",
        ...(s.hold ? { hold: s.hold } : {}),
      };
    });
    return { op: "replace_line", line, shots };
  });
}

const lineShape = z.object({
  speaker: z.string().describe("@handle của nhân vật"),
  text: z.string().min(1),
});

const SERIES_REF_ARG = z.string().min(1).describe("id hoặc tên series (list_series)");

const NEEDS_SERIES_OR_SESSION = "Cần series (id từ list_series) hoặc session.";

function needSeries(series: string | undefined): string {
  if (!series) throw new Error(NEEDS_SERIES_OR_SESSION);
  return series;
}

async function seriesRef(ref: string): Promise<Series> {
  return findOne((await getWorkspace()).series, ref, SERIES_WORDS);
}

async function budgetSetText(
  seriesId: string,
  usd: number | null,
  seconds: number | undefined,
): Promise<string> {
  const saved = await setBudget(seriesId, usd, seconds);
  const models = modelsInEffectText(await budgetPrices(seriesId), saved);
  if (!saved.budget) {
    return `Đã bỏ ngân sách. Video không còn trần theo ngân sách. Mô hình: ${models}.`;
  }
  const price = fitsBudget(saved.videoUsd, saved.budget.usd)
    ? `Khoảng ${formatCost(saved.videoUsd)} một video`
    : `Khoảng ${formatCost(saved.videoUsd)} một video, vượt ngân sách: xem cách sửa bằng read_prices và hỏi người dùng`;
  return `Đã đặt ngân sách ${formatCost(saved.budget.usd)} mỗi video. Độ dài series ${saved.targetSec} giây. Mô hình: ${models}. ${price}; trần khi tạo ${formatCost(ceilingOfBudget(saved.budget.usd))}. Video đang tạo giữ trần cũ.`;
}

const AUTO_ARG = "auto";

const choiceText = (model: ModelChoice) => {
  const note = groupNote(model);
  return note ? `${model.id} (${note})` : model.id;
};

const MODEL_IDS_TEXT = MODEL_KINDS.map(
  ({ kind, models }) => `${kind}: ${models.map(choiceText).join(", ")}`,
).join("; ");

async function modelsSetText(seriesId: string, kind: ModelKind, model: string): Promise<string> {
  const id = model === AUTO_ARG ? null : (currentModelId(kind, model) ?? null);
  if (model !== AUTO_ARG && id === null) {
    throw new Error(`Không có mô hình ${model} cho ${KIND_LABEL[kind]}.`);
  }
  const series = await saveSeriesChange(seriesId, (current) => {
    if (!kindsMade(!isSpeakerUnseen(current.format)).includes(kind)) {
      throw new Error(`Thể loại của series này không dùng ${KIND_LABEL[kind]}.`);
    }
    return { models: withModel(current.models, kind, id) };
  });
  const saved = await budgetOf(series.id);
  const models = modelsInEffectText(await budgetPrices(series.id), saved);
  return `Đã đổi. Mô hình: ${models}. Khoảng ${formatCost(saved.videoUsd)} một video. Video đã bắt đầu tạo giữ mô hình cũ.`;
}

async function seriesOf(sessionId: string) {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  return { ws, series };
}

const fallbackSecOf = async (sessionId: string) =>
  seriesTargetSec((await seriesOf(sessionId)).series);

const copiedNote = (number: number, savedNumber: number) =>
  `#${number} đã có video nên giữ nguyên; đã sửa trên bản mới #${savedNumber}. Báo người dùng một câu như vậy. Lần sửa sau trong lượt này dùng #${savedNumber}.`;

const lineChangeShape = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("replace"),
    line: z.number().int().min(1).describe("Số câu trong kịch bản trước lần gọi này"),
    text: z.string().min(1),
    speaker: z.string().optional().describe("@handle của nhân vật; bỏ trống là giữ người nói"),
  }),
  z.object({
    op: z.literal("insert"),
    after: z
      .number()
      .int()
      .min(0)
      .describe("Chèn sau câu số này (trong kịch bản trước lần gọi này); 0 là lên đầu"),
    speaker: z.string().describe("@handle của nhân vật"),
    text: z.string().min(1),
  }),
  z.object({
    op: z.literal("delete"),
    line: z.number().int().min(1).describe("Số câu trong kịch bản trước lần gọi này"),
  }),
]);

function changeSummary(changed: { replaced: number[]; inserted: number; deleted: number[] }) {
  const text = [
    changed.replaced.length ? `đã sửa câu ${changed.replaced.join(", ")}` : "",
    changed.inserted ? `thêm ${changed.inserted} câu` : "",
    changed.deleted.length ? `xóa câu ${changed.deleted.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return text && `${text[0]?.toLocaleUpperCase("vi")}${text.slice(1)}`;
}

function reasonFor(host: ToolHost, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return host.outside ? outsideError(message) : message;
}

const stagingStarts = (host: ToolHost) =>
  host.outside ? "ngay bây giờ" : "ngay khi bạn trả lời xong";

const FEEDBACK_LINES = 8;

export async function recentFeedback(seriesId: string, skipLatest = false): Promise<string> {
  const text = await readFile(dataFile("feedback.jsonl"), "utf8").catch(() => "");
  if (!text) return "";
  const sessions = new Set(
    (await getWorkspace()).sessions.filter((s) => s.seriesId === seriesId).map((s) => s.id),
  );
  const rows = text
    .split("\n")
    .flatMap((line) => {
      try {
        const row = JSON.parse(line) as {
          at?: string;
          sessionId?: string;
          request?: string;
          summary?: string;
        };
        return row.sessionId && sessions.has(row.sessionId) ? [row] : [];
      } catch {
        return [];
      }
    })
    .slice(0, skipLatest ? -1 : undefined)
    .slice(-FEEDBACK_LINES);
  return rows
    .map((r) => `- ${(r.at ?? "").slice(0, 10)}: "${r.request ?? ""}" → ${r.summary ?? ""}`)
    .join("\n");
}

const rememberFix = (
  host: ToolHost,
  script: Script,
  job: VideoJob,
  fix: { summary: string; changes: unknown; priceUsd: number },
) =>
  appendFile(
    dataFile("feedback.jsonl"),
    `${JSON.stringify({
      at: board.now(),
      sessionId: host.sessionId,
      scriptId: script.id,
      request: host.request,
      ...fix,
      phase: jobPhase(job),
      checks: job.frames.filter((f) => f.check).map((f) => ({ still: f.id, found: f.check })),
      shotStills: job.shots.map((s) => frameFor(job, s)?.source ?? null),
    })}\n`,
    "utf8",
  ).catch(() => {});

const START_STEP = {
  preview: "tạo các cảnh chính và giọng rồi dừng để người dùng duyệt",
  whole: "tạo video",
  afterReview: "quay tiếp sau khi người dùng duyệt",
  resume: "tạo tiếp phần còn lại",
} as const;

interface VideoStart {
  number: number;
  script: Script;
  usd: number;
  unknownPrice: boolean;
  commit: boolean;
  pauses: boolean;
  step: string;
  state: string;
  ceilingUsd?: number;
}

function blockerText(blocker: Blocker, assets: Asset[]): string {
  if (blocker.kind === "one-voice") {
    return "thể loại này chỉ có một giọng; sửa kịch bản để một nhân vật nói mọi câu";
  }
  if (blocker.kind === "unknown-speaker") {
    return `người nói "${blocker.speaker}" chưa là nhân vật trong Thư viện`;
  }
  const name = assets.find((a) => a.id === blocker.characterId)?.name ?? "?";
  if (blocker.kind === "voice-not-read") {
    return `giọng của ${name} chưa đọc lời dẫn được; tạo lại giọng (make_voice)`;
  }
  return `${name} chưa có ảnh (make_library_picture)`;
}

const STAGING_SHORT: Partial<Record<StagingStatus, string>> = {
  none: "chưa dàn dựng (stage_scripts)",
  staging: "đang dàn dựng, chờ xong rồi thử lại",
  failed: "dàn dựng bị lỗi (stage_scripts)",
  outdated: "dàn dựng cũ (stage_scripts)",
};

function atCeilingText(job: VideoJob): string | null {
  const wait = ceilingWait(job);
  if (!wait) return null;
  return `đang chờ ở trần ngân sách ${formatCost(job.ceilingUsd ?? 0)} (đã chi ${formatCost(spentUsd(job))}), cần thêm ${formatCost(wait.neededUsd)} để xong; hỏi người dùng rồi continue_video, hoặc stop_video để thôi`;
}

const OVER_BUDGET_WAYS =
  "chưa tạo; fit_to_budget để đưa về ngân sách, hoặc keep_over_budget nếu người dùng đồng ý giữ nguyên";

const STARTED_OVER_BUDGET_WAY =
  "chưa tạo tiếp; video đã bắt đầu nên không đưa về ngân sách được, chỉ keep_over_budget nếu người dùng đồng ý giữ nguyên";

const overBudgetText = (job: VideoJob, budgetUsd: number) =>
  fitsByStagingAgain(job)
    ? `vượt ngân sách (${formatCost(priceWithSpentUsd(job))} trên ${formatCost(budgetUsd)}), ${OVER_BUDGET_WAYS}`
    : `bắt đầu trước khi có ngân sách và vượt (đã chi ${formatCost(committedUsd(job))}, tổng khoảng ${formatCost(priceWithSpentUsd(job))} trên ${formatCost(budgetUsd)}), ${STARTED_OVER_BUDGET_WAY}`;

function startRefusal(
  job: VideoJob | null,
  script: Script,
  staging: Staging,
  blockers: string[],
  places: SeriesPlaces,
  assets: readonly Asset[],
  budgetUsd: number | undefined,
): string | null {
  if (job?.dubbed) return "video làm theo cách cũ; người dùng tạo lại trong M5 Studio";
  const waiting = job && atCeilingText(job);
  if (waiting) return waiting;
  if (blockers.length) return blockers.join("; ");
  if (budgetUsd !== undefined && waitsForBudgetChoice(job, budgetUsd)) {
    return overBudgetText(job, budgetUsd);
  }
  if (!job || job.status === "idle") {
    return readyToMake(job, script, places)
      ? null
      : (STAGING_SHORT[staging.status] ?? "chưa dàn dựng");
  }
  if (makingVideo(job)) return "đang tạo";
  if (job.status === "done") return "đã xong";
  if (failedUnpaid(job)) return "dàn dựng bị lỗi trước khi tốn tiền (stage_scripts)";
  if (placeNeededButGone(job, assets)) return PLACE_GONE;
  const refused = onlyRefusedLinesLeft(job) ? refusedLines(job)[0] : undefined;
  if (refused) return refusedLineRefusal(refused);
  return null;
}

function stepOf(job: VideoJob): string {
  if (job.status === "review") return START_STEP.afterReview;
  if (stopsForPreview(job)) return START_STEP.preview;
  return job.status === "idle" ? START_STEP.whole : START_STEP.resume;
}

function readyWarnings(check: ReadyCheck, numberOf: (id: string) => number): string[] {
  return [
    ...check.makeable
      .filter((c) => c.overTarget)
      .map(
        (c) =>
          `#${numberOf(c.script.id)} dài ~${Math.round(c.seconds)} giây, hơn mục tiêu ${c.targetSec}`,
      ),
    ...check.sharedVoices.map(
      (group) => `${group.map((a) => a.name).join(", ")} dùng chung một giọng`,
    ),
    ...check.places.map((p) => `ảnh bối cảnh ${p.name} có điểm cần người dùng xem lại`),
  ];
}

async function seriesPlaceOf(sessionId: string): Promise<SeriesPlaces> {
  const { ws, session } = await board.findSession(sessionId);
  return seriesPlaces(
    ws.series.find((s) => s.id === session.seriesId),
    ws.assets,
  );
}

async function videoStarts(sessionId: string, numbers: number[]) {
  const asked = [...new Set(numbers)];
  const { ordered, scripts } = await pick(sessionId, asked);
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const places = seriesPlaces(series, ws.assets);
  const committed = committedIds(session, ordered);
  const check = readyCheck(
    ordered,
    scripts.filter((s) => !committed.includes(s.id)).map((s) => s.id),
    ws.assets,
    {
      placeIds: series?.environmentIds ?? [],
      seriesTargetSec: seriesTargetSec(series ?? {}),
      format: series?.format ?? null,
    },
  );
  const starts: VideoStart[] = [];
  const skipped: string[] = [];
  for (const [i, script] of scripts.entries()) {
    const number = asked[i] as number;
    const saved = await video.jobFor(sessionId, script.id);
    const job = saved && followSeriesModels(saved, series ? seriesPickedModels(series) : undefined);
    const blockers = (check.blocked.find((c) => c.script.id === script.id)?.blockers ?? []).map(
      (b) => blockerText(b, ws.assets),
    );
    const why = startRefusal(
      job,
      script,
      await video.stagingOf(sessionId, script.id),
      blockers,
      places,
      ws.assets,
      series?.budget?.usd,
    );
    if (why || !job) {
      skipped.push(`#${number}: ${why ?? "chưa dàn dựng"}`);
      continue;
    }
    const commit = !committed.includes(script.id);
    const usd = holdPriceUsd(job);
    const ceilingUsd = withCeilingFromBudget(job, series?.budget?.usd).ceilingUsd;
    const step = stepOf(job);
    starts.push({
      number,
      script,
      usd,
      unknownPrice: unknownPriceSteps(job) > 0,
      commit,
      pauses: stopsForPreview(job),
      step,
      state: [script.id, job.status, job.rev ?? 0, job.updatedAt, commit, step, usd].join(":"),
      ...(ceilingUsd === undefined ? {} : { ceilingUsd }),
    });
  }
  const warnings = readyWarnings(check, (id) => numberOf(ordered, id)).filter(
    (w) => starts.some((s) => s.commit && w.includes(`#${s.number} `)) || !w.startsWith("#"),
  );
  return { session, starts, skipped, warnings };
}

const planOf = (starts: VideoStart[]) => ({
  usd: starts.reduce((n, s) => n + s.usd, 0),
  state: starts.map((s) => s.state).join("|"),
});

const startLine = (s: VideoStart) =>
  `- #${s.number} "${s.script.title}": ${s.step}, khoảng ${formatCost(s.usd)}${s.unknownPrice ? " (có bước chưa biết giá)" : ""}${s.ceilingUsd === undefined ? "" : `; trần ngân sách ${formatCost(s.ceilingUsd)}`}`;

const PAUSE_HINT =
  "dừng sau các cảnh chính và giọng để người dùng duyệt: xem khung hình bằng view_scene_picture, rồi gọi make_videos lần nữa để quay tiếp.";

function videoStateLine(
  job: VideoJob,
  script: Script,
  staging: Staging,
  places: SeriesPlaces,
  budgetUsd?: number,
): string {
  const waiting = job.status === "done" ? null : atCeilingText(job);
  if (waiting) return waiting;
  if (budgetUsd !== undefined && waitsForBudgetChoice(job, budgetUsd)) {
    return fitsByStagingAgain(job)
      ? `đã dàn dựng, ${overBudgetText(job, budgetUsd)}`
      : overBudgetText(job, budgetUsd);
  }
  switch (job.status) {
    case "idle":
      return readyToMake(job, script, places)
        ? stopsForPreview(job)
          ? `đã dàn dựng, chưa tạo; tạo các cảnh chính khoảng ${formatCost(holdPriceUsd(job))}, cả video khoảng ${formatCost(costToFinishUsd(job) ?? 0)}`
          : `đã dàn dựng, chưa tạo; tạo khoảng ${formatCost(holdPriceUsd(job))}`
        : (STAGING_SHORT[staging.status] ?? "chưa dàn dựng");
    case "waiting":
      return "đang chờ tới lượt";
    case "running": {
      const progress =
        job.pause && !job.reviewed
          ? "đang tạo các cảnh chính để người dùng duyệt"
          : `đang tạo, ${doneShots(job)}/${job.shots.length} cảnh xong`;
      return job.offline
        ? `${progress}; ${waitLine(job.offline).toLocaleLowerCase("vi")}`
        : progress;
    }
    case "review":
      return `dừng chờ duyệt các cảnh chính và giọng; quay tiếp khoảng ${formatCost(holdPriceUsd(job))}`;
    case "stopped":
      return `đã dừng; tạo tiếp khoảng ${formatCost(holdPriceUsd(job))}`;
    case "failed":
      return failedUnpaid(job)
        ? "dàn dựng bị lỗi (stage_scripts)"
        : refusedLines(job).length
          ? `${refusedLines(job).map(refusedLineRefusal).join(" ")} (đổi lời bằng draft_line_words hoặc change_words)`
          : `lỗi giữa chừng${job.error ? `: ${outsideError(job.error)}` : ""}; tạo tiếp khoảng ${formatCost(holdPriceUsd(job))}`;
    case "done":
      return "xong";
  }
}

const LEFT_OUT_TEXT: Record<LeftOutWhy, string> = {
  "staging-failed": "dàn dựng bị lỗi",
  "unknown-price": "có bước chưa biết giá, chờ người dùng giữ nút ở bước Video",
  "place-gone": "bối cảnh của video không còn trong Thư viện",
  "over-maximum": "giá thật vượt mức tối đa, chờ người dùng giữ nút ở bước Video",
  "over-budget": `vượt ngân sách sau dàn dựng, ${OVER_BUDGET_WAYS}`,
  refused: "chưa tạo được",
  gone: "kịch bản đã xóa",
};

async function scriptsForOrder(sessionId: string, numbers: number[] | undefined) {
  const asked = [...new Set(numbers ?? [])];
  const { scripts } = await pick(sessionId, asked);
  const plan = await planOrder(
    sessionId,
    scripts.map((s) => s.id),
  );
  const { ws } = await board.findSession(sessionId);
  const number = (id: string) => numberOf(plan.ordered, id);
  const chosen = new Set([...plan.toMake, ...plan.blocked.map((c) => c.script)].map((s) => s.id));
  const notOpen = scripts
    .filter((s) => !chosen.has(s.id))
    .map((s) =>
      committedIds(plan.session, plan.ordered).includes(s.id)
        ? `#${number(s.id)}: đã gửi làm video (make_videos)`
        : `#${number(s.id)}: chưa có lời thoại xong`,
    );
  const blocked = plan.blocked.map(
    (c) =>
      `#${number(c.script.id)}: ${c.blockers.map((b) => blockerText(b, ws.assets)).join(", ")}`,
  );
  const unpriced = plan.unpriced.map(
    (s) => `#${number(s.id)}: có bước chưa biết giá; gửi làm video rồi tạo bằng make_videos`,
  );
  const overBudget = plan.overBudget.map(
    (s) => `#${number(s.id)}: vượt ngân sách, ${OVER_BUDGET_WAYS}`,
  );
  return { plan, number, skipped: [...blocked, ...unpriced, ...overBudget, ...notOpen] };
}

const orderPlanOf = (plan: OrderPlan) => ({
  usd: plan.price.maxUsd,
  state: [
    ...plan.price.lines.map((l) => `${l.scriptId}:${l.staged}:${l.usd.toFixed(4)}`),
    plan.price.maxUsd.toFixed(4),
  ].join("|"),
});

function orderLines(plan: OrderPlan, number: (id: string) => number): string[] {
  return plan.price.lines.map((line) => {
    const script = plan.toMake.find((s) => s.id === line.scriptId);
    return `- #${number(line.scriptId)} "${script?.title ?? ""}": ${line.staged ? "đã dàn dựng" : "chưa dàn dựng, sẽ dàn dựng trước"}, khoảng ${formatCost(line.usd)}`;
  });
}

function openOrderLine(order: VideoOrder): string {
  const left = order.leftOut.length
    ? ` Bỏ ra ${order.leftOut.length}: ${[...new Set(order.leftOut.map((l) => LEFT_OUT_TEXT[l.why]))].join("; ")}.`
    : "";
  return `Lượt tạo video đang chạy: ${unsettledIds(order).length} đang dàn dựng hoặc chờ, ${order.started.length} đã bắt đầu, tối đa ${formatCost(order.maxUsd)}.${left} Dừng cả lượt bằng stop_video không có number.`;
}

const fixChangeShape = {
  number: z.number().int().min(1),
  summary: z
    .string()
    .min(1)
    .max(120)
    .describe("Một câu ngắn bằng ngôn ngữ của người dùng: sẽ sửa gì"),
  changes: z.array(changeShape).min(1).max(8),
};

async function fixToMake(
  sessionId: string,
  { number, changes }: { number: number; changes: z.infer<typeof changeShape>[] },
) {
  const { scripts } = await pick(sessionId, [number]);
  const script = scripts[0] as Script;
  const job = await video.jobFor(sessionId, script.id);
  if (!job) throw new Error(`#${number} chưa có video nên chưa có gì để sửa.`);
  if (job.packedAt) throw new Error(`${PACKED_NO_FIX}.`);
  if (!canFix(job) && !refusedLinesRewordable(job)) {
    throw new Error(
      `Video #${number} chưa sửa được lúc này: ${videoStateLine(job, script, { status: "started", reasons: [] }, await seriesPlaceOf(sessionId))}.`,
    );
  }
  const fixes = toChanges(changes, job, (await getWorkspace()).assets, script);
  const price = await video.priceFix(sessionId, script.id, fixes);
  return { script, job, fixes, price };
}

async function heldAtCeilingOf(sessionId: string, number: number) {
  const { scripts } = await pick(sessionId, [number]);
  const script = scripts[0] as Script;
  const job = await video.jobFor(sessionId, script.id);
  const held = job && ceilingWait(job);
  if (!job || !held) throw new Error(`Video #${number} không chờ ở trần ngân sách.`);
  return {
    scriptId: script.id,
    usd: held.neededUsd,
    ceilingUsd: job.ceilingUsd ?? 0,
    spentUsd: spentUsd(job),
    state: `${script.id}:${held.at}`,
  };
}

const fixPlanOf = ({ script, job, fixes, price }: Awaited<ReturnType<typeof fixToMake>>) => ({
  usd: price.priceUsd,
  state: [script.id, price.rev, job.status, JSON.stringify(fixes)].join(":"),
});

const fixParts = (price: { stills: number; shots: number }) =>
  [price.stills ? `${price.stills} khung hình` : "", price.shots ? `${price.shots} cảnh` : ""]
    .filter(Boolean)
    .join(", ") || "phần ghép";

const wordsTitle = (fixes: readonly FixChange[]) => {
  const lines = fixes.flatMap((c) => (c.op === "change_words" ? [c.line + 1] : []));
  return lines.length ? `Đổi lời câu ${lines.join(", ")}` : null;
};

const remadeParts = (
  fixes: readonly FixChange[],
  price: { stills: number; shots: number; scenes: number[] },
) => (wordsTitle(fixes) && price.scenes.length ? scenesText(price.scenes) : fixParts(price));

const FIX_CHANGES_TEXT =
  "redo_shot (quay lại một cảnh; cảnh speaker thì tạo lại đoạn lời nói của nó; cảnh wide/detail thì vẽ lại khung hình của nó), redo_still (vẽ lại khung hình toàn cảnh hoặc của một nhân vật, kéo theo mọi cảnh dùng nó), replace_line (đổi thứ người xem thấy trong một câu thoại), change_words (đổi chữ của một hay nhiều câu thoại của video đã xong, cùng người nói, cùng vị trí: chỉ đoạn lời có chữ đổi được tạo lại, kịch bản và dàn dựng theo lời mới, cùng kịch bản, không có bản mới; cũng là cách duy nhất để video lỗi có câu bị từ chối tạo tiếp: lời mới giữ ý, giọng điệu và gần bằng số âm tiết, không chê bai ngoại hình hay xúc phạm ai, rồi video tạo tiếp phần còn lại).";

export const TOOLS = [
  define({
    name: "list_scripts",
    description:
      "Danh sách kịch bản trên bảng theo thứ tự trên bảng: số, tiêu đề, hook, độ dài ước tính, trạng thái. Số của một kịch bản không đổi suốt phiên, nên có thể có khoảng trống sau khi xóa. [đã có video] là kịch bản đã gửi làm video.",
    shape: {},
    pending: "Xem bảng kịch bản",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run(_args, host) {
      const ordered = await board.orderedScripts(host.sessionId);
      const sent = await board.sentScriptIds(host.sessionId);
      const { assets } = await getWorkspace();
      const fallbackSec = await fallbackSecOf(host.sessionId);
      host.label("Xem bảng kịch bản");
      if (ordered.length === 0) return "Bảng chưa có kịch bản nào.";
      return ordered
        .map((s) => {
          const state =
            s.status === "writing"
              ? " [đang viết]"
              : s.status === "failed"
                ? " [chưa viết được]"
                : ` (~${seconds(s, fallbackSec)} giây)`;
          const tags = `${s.pinned ? " [ghim]" : ""}${sent.has(s.id) ? " [đã có video]" : ""}${
            s.version ? ` [bản ${s.version}]` : ""
          }`;
          const product = assets.find((a) => a.id === s.productIds[0])?.name;
          return `#${scriptNumber(s)}${tags} ${s.title || "(chưa có tiêu đề)"} — ${s.hook}${state}${
            product ? ` [${product}]` : ""
          }`;
        })
        .join("\n");
    },
  }),

  define({
    name: "read_scripts",
    description:
      "Đọc đầy đủ các kịch bản theo số: tiêu đề, hook, lời thoại, sản phẩm, ghi chú dàn dựng, và khi đã có: dàn dựng của video (cảnh đánh số, người xem thấy gì, lời nghe trong cảnh, ý người dùng đã lưu).",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30) },
    pending: "Đọc kịch bản",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run({ numbers }, host) {
      const { scripts } = await pick(host.sessionId, numbers);
      host.label(`Đọc ${list(numbers)}`);
      const ctx = await board.writerContext(host.sessionId);
      const plans = await Promise.all(
        scripts.map(async (s) =>
          describePlan(
            await video.jobFor(host.sessionId, s.id),
            await video.stagingOf(host.sessionId, s.id),
          ),
        ),
      );
      return scripts
        .map(
          (s, i) =>
            `#${numbers[i]} (~${seconds(s, ctx.targetSec)} giây, mục tiêu ${scriptTargetSec(s, ctx.targetSec)} giây):\n${writer.asJson(ctx, s)}${
              plans[i] ? `\n${plans[i]}` : ""
            }`,
        )
        .join("\n\n");
    },
  }),

  define({
    name: "update_script",
    description:
      "Viết lại trực tiếp cả một kịch bản do bạn tự viết. Chỉ gửi các trường cần đổi; lines thay toàn bộ lời thoại. Sửa, thêm hay xóa vài câu thì dùng edit_lines, không dùng update_script. Trả về độ dài ước tính và cảnh báo nếu có.",
    shape: {
      number: z.number().int().min(1),
      title: z.string().max(80).optional(),
      hook: z.string().max(160).optional(),
      lines: z.array(lineShape).min(2).max(MAX_SCRIPT_LINES).optional(),
      products: z.array(z.string()).optional().describe("@handle sản phẩm"),
      staging: z.string().max(400).optional(),
    },
    pending: "Sửa kịch bản",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number, ...patch }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const current = scripts[0] as Script;
      host.label(`Sửa #${number}`);
      const ctx = await board.writerContext(host.sessionId);
      const base = JSON.parse(writer.asJson(ctx, current)) as writer.RawScript;
      const written = writer.normalise(ctx, {
        ...base,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.hook !== undefined ? { hook: patch.hook } : {}),
        ...(patch.lines ? { lines: patch.lines } : {}),
        ...(patch.products ? { products: patch.products } : {}),
        ...(patch.staging !== undefined ? { staging: patch.staging } : {}),
      });
      const changes: Partial<writer.WrittenScript> = {};
      if (patch.title !== undefined) changes.title = written.title;
      if (patch.hook !== undefined) changes.hook = written.hook;
      if (patch.lines) changes.lines = written.lines;
      if (patch.products) changes.productIds = written.productIds;
      if (patch.staging !== undefined) changes.staging = written.staging;
      const { script: saved, copied } = await board.agentUpdate(
        host.sessionId,
        current.id,
        changes,
        host.log,
      );
      const savedNumber = numberOf(await board.orderedScripts(host.sessionId), saved.id);

      const warnings: string[] = [];
      const unknown = saved.lines.filter((l) => !l.characterId && ctx.characters.length);
      if (unknown.length) {
        warnings.push(
          `người nói không có trong series: ${[...new Set(unknown.map((l) => l.speaker))].join(", ")}`,
        );
      }
      if (patch.products && written.productIds.length < patch.products.length) {
        warnings.push("có sản phẩm không có trong series nên đã bỏ");
      }
      const where = copied ? copiedNote(number, savedNumber) : `Đã cập nhật #${number}.`;
      return `${where} ${lengthLine(saved, ctx.targetSec)}${
        warnings.length ? ` Cần sửa: ${warnings.join("; ")}.` : ""
      }`;
    },
  }),

  define({
    name: "edit_lines",
    description:
      "Sửa, thêm hoặc xóa vài câu thoại của một kịch bản; mọi câu khác giữ nguyên từng chữ. line và after là số câu như khi đọc kịch bản trước lần gọi này (read_scripts), kể cả khi cùng lần gọi có thêm hay xóa câu khác. Kịch bản [đã có video] được sửa trên bản mới. Chỉ đổi chữ vài câu của một video đã xong (sửa câu này trong video, không cần bản mới): dùng change_words của propose_video_fix hoặc fix_video, hay draft_line_words. Trả về các câu đã đổi và độ dài ước tính.",
    shape: {
      number: z.number().int().min(1),
      changes: z.array(lineChangeShape).min(1).max(30),
    },
    pending: "Sửa câu thoại",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number, changes }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const current = scripts[0] as Script;
      host.label(`Sửa câu #${number}`);
      const ctx = await board.writerContext(host.sessionId);
      const resolved = changes.map((c): LineChange => {
        if (c.op === "delete") return c;
        if (c.op === "insert") return { ...c, speaker: writer.speakerOf(ctx, c.speaker) };
        const { speaker, ...rest } = c;
        return speaker === undefined ? rest : { ...rest, speaker: writer.speakerOf(ctx, speaker) };
      });
      const changed = applyLineChanges(current.lines, resolved);
      const summary = changeSummary(changed);
      if (!summary)
        return `Không câu nào của #${number} thay đổi. ${lengthLine(current, ctx.targetSec)}`;
      const { script: saved, copied } = await board.agentUpdate(
        host.sessionId,
        current.id,
        { lines: structuredClone(changed.lines) },
        host.log,
      );
      const savedNumber = numberOf(await board.orderedScripts(host.sessionId), saved.id);
      const unknown = changed.lines.filter(
        (l) => !l.characterId && ctx.characters.length && !current.lines.includes(l),
      );
      const where = copied ? `${copiedNote(number, savedNumber)} ` : `#${number}: `;
      return `${where}${summary}. ${lengthLine(saved, ctx.targetSec)}${
        unknown.length
          ? ` Cần sửa: người nói không có trong series: ${[...new Set(unknown.map((l) => l.speaker))].join(", ")}.`
          : ""
      }`;
    },
  }),

  define({
    name: "add_script",
    description:
      'Thêm một kịch bản do bạn tự viết đầy đủ (tiêu đề, hook, lời thoại) vào cuối bảng của phiên. Người nói là @handle nhân vật của series. Dùng khi đã có sẵn lời (ví dụ chuyển thể một video tham khảo); muốn ứng dụng tự viết lời theo đề tài thì dùng add_scripts. Series có sản phẩm thì phải gửi product (trừ khi cách nhắc là "Không nhắc" hoặc series chọn không có sản phẩm): viết kịch bản quanh sản phẩm cho kịch bản mới mà read_series cho biết, hoặc sản phẩm người dùng nêu; chỉ gửi "không" khi người dùng muốn video không có sản phẩm. Trả về số của kịch bản và độ dài ước tính.',
    shape: {
      title: z.string().min(1).max(80),
      hook: z.string().min(1).max(160),
      lines: z.array(lineShape).min(2).max(MAX_SCRIPT_LINES),
      product: z.string().optional().describe('@handle sản phẩm của video này, hoặc "không"'),
      staging: z.string().max(400).optional(),
      seconds: z
        .number()
        .int()
        .min(MIN_TARGET_SEC)
        .max(MAX_TARGET_SEC)
        .optional()
        .describe("Độ dài video (giây)"),
    },
    pending: "Thêm kịch bản",
    cost: "free",
    reach: "outside",
    async run({ title, hook, lines, product, staging, seconds: targetSec }, host) {
      const { ws, series } = await seriesOf(host.sessionId);
      const missing =
        product === undefined
          ? missingProductProblem(
              series,
              ws.assets.filter((a) => a.kind === "product"),
            )
          : null;
      if (missing) throw new Error(missing);
      const chosen = product === undefined ? null : productArg(ws.assets, product);
      if (chosen) await board.joinSeries(series, [chosen.id]);
      const ctx = await board.writerContext(host.sessionId);
      const written = writer.normalise(ctx, {
        title,
        hook,
        lines,
        products: chosen ? [`@${chosen.handle}`] : [],
        staging: staging ?? "",
      });
      host.label(`Thêm kịch bản ${title}`);
      const saved = await board.agentInsert(host.sessionId, written, targetSec ?? null, host.log);
      const number = numberOf(await board.orderedScripts(host.sessionId), saved.id);
      const unknown = saved.lines.filter((l) => !l.characterId && ctx.characters.length);
      return `Đã thêm #${number}. ${lengthLine(saved, ctx.targetSec)}${
        unknown.length
          ? ` Cần sửa: người nói không có trong series: ${[...new Set(unknown.map((l) => l.speaker))].join(", ")}.`
          : ""
      }`;
    },
  }),

  define({
    name: "copy_script",
    description:
      "Tạo một bản sao y hệt của một kịch bản (lời thoại, tiêu đề, hook, sản phẩm, ghi chú dàn dựng, độ dài), đặt ngay sau kịch bản đó với một số mới; số các kịch bản khác giữ nguyên. Bản gốc đã dàn dựng thì bản sao mang sẵn dàn dựng đó. Dùng được cho mọi kịch bản, kể cả [đã có video]. Dùng khi người dùng muốn một kịch bản giống #N với vài thay đổi: copy_script rồi edit_lines trên bản sao. Trả về số của bản sao.",
    shape: { number: z.number().int().min(1) },
    pending: "Sao chép kịch bản",
    cost: "free",
    reach: "chat-and-outside",
    async run({ number }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      host.label(`Sao chép #${number}`);
      const source = scripts[0] as Script;
      const copy = await board.agentCopy(host.sessionId, source.id, host.log);
      await video
        .carryToCopy(host.sessionId, source.id, copy.id)
        .catch((e) => console.warn("[video] copy staging:", e.message));
      const copyNumber = numberOf(await board.orderedScripts(host.sessionId), copy.id);
      return `Đã tạo bản sao #${copyNumber} của #${number}, giống hệt bản gốc. Sửa trên #${copyNumber}; #${number} giữ nguyên.`;
    },
  }),

  define({
    name: "set_length",
    description:
      "Đặt độ dài video (giây) cho các kịch bản mà không đổi lời thoại: nhân vật tự nói nhanh hơn khi lời nhiều để vừa độ dài. Dùng khi người dùng muốn độ dài mới hay nhịp nhanh hơn cho kịch bản đang có. Kịch bản [đã có video] được đặt trên bản mới. Trả về độ dài ước tính của từng kịch bản.",
    shape: {
      numbers: z.array(z.number().int().min(1)).min(1).max(30),
      seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC),
    },
    pending: "Đặt độ dài",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers, seconds: targetSec }, host) {
      const { scripts } = await pick(host.sessionId, numbers);
      host.label(`Độ dài ${list(numbers)}: ${targetSec} giây`);
      const fallbackSec = await fallbackSecOf(host.sessionId);
      const results = await board.agentSetLength(
        host.sessionId,
        scripts.map((s) => s.id),
        targetSec,
        host.log,
      );
      const ordered = await board.orderedScripts(host.sessionId);
      return results
        .map((r, i) => {
          const number = numbers[i] as number;
          if (r.outcome === "writing") return `#${number}: đang được viết, chưa đặt được.`;
          const where = r.copied
            ? `#${number} đã có video nên đặt trên bản mới #${numberOf(ordered, r.script.id)}`
            : `#${number}`;
          const done = r.outcome === "same" ? `đã là ${targetSec} giây` : `đặt ${targetSec} giây`;
          return `${where}: ${done}. ${lengthLine(r.script, fallbackSec)}`;
        })
        .join("\n");
    },
  }),

  define({
    name: "read_prices",
    description:
      "Đọc giá: giá từng kịch bản (giá sau dàn dựng nếu đã dàn dựng, còn lại ước tính theo độ dài), ngân sách mỗi video và trần khi tạo, tổng cả lô, video nào vượt ngân sách hay đang chờ ở trần, mô hình đang dùng, giá mỗi video của series như dòng Giá mỗi video ở trang series (vượt ngân sách thì kèm cách sửa), giá một video theo độ dài với mô hình đang dùng, và với mỗi loại mô hình thể loại này dùng, giá một video theo từng mô hình kèm giá riêng của mô hình đó (mỗi giây, mỗi ảnh hoặc mỗi đoạn, như trong menu Mô hình). amount: số tiền một video để biết làm được dài nhất bao nhiêu giây và với mô hình nào. series: id hoặc tên series khác (list_series); khi đó chỉ có ngân sách và giá theo mô hình và độ dài của series đó, không cần phiên. Đọc giá này trước khi nói về tiền hay đề xuất độ dài và mô hình.",
    shape: {
      amount: z.number().positive().max(100).optional(),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Xem giá",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run({ amount, series }, host) {
      host.label("Xem giá");
      const own = (await seriesOf(host.sessionId)).series;
      const asked = series ? await seriesRef(series) : own;
      return asked.id === own.id
        ? pricesText(host.sessionId, amount)
        : seriesPricesText(asked.id, amount);
    },
    async withoutSession({ amount, series }) {
      return seriesPricesText((await seriesRef(needSeries(series))).id, amount);
    },
  }),

  define({
    name: "set_budget",
    description: `Đặt hay bỏ ngân sách mỗi video của series, như ô Ngân sách trong cài đặt series: chỉ số tiền. Miễn phí. usd null là bỏ ngân sách (loại để Tự động về mô hình mặc định). Đặt số tiền không đổi độ dài và không đổi mô hình người dùng đã chọn; loại để Tự động lấy mô hình tốt nhất vừa ngân sách. Số tiền nhỏ hơn giá video hiện tại vẫn được lưu; khi đó giá mỗi video vượt ngân sách: đọc read_prices để biết cách sửa, rồi hỏi người dùng. Độ dài thuộc định hướng series (target_seconds của update_series_direction hay update_series), không thuộc ngân sách; seconds ở đây chỉ còn để tương thích và đi đúng đường đó (độ dài không vừa ngân sách bị từ chối kèm giá). series: id hoặc tên series (list_series), bỏ trống là series của phiên này; ngân sách thuộc series nên không cần phiên. Mỗi video không bao giờ tự chi quá trần (ngân sách cộng phần dự phòng); hết trần thì video chờ người dùng giữ Tiếp tục. Trả về mô hình đang dùng (Tự động hay người dùng chọn) và giá một video.`,
    shape: {
      usd: z.number().positive().max(100).nullable(),
      seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC).optional(),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Đặt ngân sách",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ usd, seconds, series }, host) {
      const target = series ? await seriesRef(series) : (await seriesOf(host.sessionId)).series;
      host.label(usd === null ? "Bỏ ngân sách" : `Ngân sách ${formatCost(usd)}`);
      return budgetSetText(target.id, usd, seconds);
    },
    async withoutSession({ usd, seconds, series }) {
      return budgetSetText((await seriesRef(needSeries(series))).id, usd, seconds);
    },
  }),

  define({
    name: "set_models",
    description: `Chọn mô hình của series cho một loại, như menu Mô hình ở trang series. Miễn phí. kind: image (Hình ảnh), speech (Video nhân vật nói), motion (Video cảnh quay), sound (Hiệu ứng âm thanh); thể loại không có nhân vật nói trên hình (kể chuyện có giọng đọc, video không lộ mặt) không dùng speech. model: auto (Tự động: không có ngân sách là mô hình mặc định, có ngân sách là mô hình tốt nhất vừa ngân sách) hoặc id mô hình (${MODEL_IDS_TEXT}). Series có ngân sách thì mô hình làm video vượt ngân sách bị từ chối kèm giá và ngân sách; giá từng mô hình xem bằng read_prices. Chỉ đổi khi người dùng chọn. Video đã bắt đầu tạo giữ mô hình cũ. series: id hoặc tên series, bỏ trống là series của phiên này.`,
    shape: {
      kind: z.enum(MODEL_KIND_ORDER as [ModelKind, ...ModelKind[]]),
      model: z.string().min(1),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Đổi mô hình",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ kind, model, series }, host) {
      const target = series ? await seriesRef(series) : (await seriesOf(host.sessionId)).series;
      host.label("Đổi mô hình");
      return modelsSetText(target.id, kind, model);
    },
    async withoutSession({ kind, model, series }) {
      return modelsSetText((await seriesRef(needSeries(series))).id, kind, model);
    },
  }),

  define({
    name: "fit_to_budget",
    description:
      "Đưa các video đã dàn dựng mà vượt ngân sách về ngân sách, như nút Đưa về ngân sách: kịch bản dài hơn độ dài của series được rút gọn trước (giữ ý chính và câu chốt), rồi dàn dựng lại với ít ảnh và ít giây chuyển động hơn. Miễn phí (dùng Claude của người dùng). Chỉ cho video chưa bắt đầu tạo. Dàn dựng lại xong có thể vẫn vượt: xem bằng read_prices, rồi hỏi người dùng giữ nguyên (keep_over_budget) hay sửa kịch bản. Không tự gọi lại nhiều lần.",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30) },
    pending: "Đưa về ngân sách",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers }, host) {
      const { ordered, scripts } = await pick(host.sessionId, numbers);
      host.label(`Đưa ${list(numbers)} về ngân sách`);
      const report = await fitToBudget(
        host.sessionId,
        scripts.map((s) => s.id),
      );
      const numbersOf = (ids: readonly string[]) => list(ids.map((id) => numberOf(ordered, id)));
      const skipped = scripts.filter(
        (s) => !report.restaged.includes(s.id) && !report.notShortened.includes(s.id),
      );
      return [
        report.shortened.length ? `Đã rút gọn ${numbersOf(report.shortened)}.` : "",
        report.notShortened.length
          ? `${numbersOf(report.notShortened)} chưa rút gọn được nên chưa dàn dựng lại.`
          : "",
        report.restaged.length
          ? `${numbersOf(report.restaged)} đang dàn dựng lại ${stagingStarts(host)}. Xong thì xem giá mới bằng read_prices; nếu vẫn vượt, báo người dùng giá mới.`
          : "",
        skipped.length
          ? `${numbersOf(skipped.map((s) => s.id))} chưa dàn dựng hoặc đã bắt đầu tạo.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "shorten_scripts",
    description:
      "Rút gọn các kịch bản chưa dàn dựng mà giá ước tính vượt ngân sách cho vừa độ dài của series, như nút Rút gọn ở bước Kịch bản: giữ ý chính và câu chốt. Miễn phí (dùng Claude của người dùng). numbers bỏ trống là mọi kịch bản vượt ngân sách theo read_prices. Kịch bản chưa có video được sửa tại chỗ; kịch bản đã bắt đầu tạo video được rút gọn trên bản mới của cùng kịch bản, bản cũ giữ nguyên. Không tự dàn dựng lại. Video đã dàn dựng mà vượt thì dùng fit_to_budget. Xong thì xem giá mới bằng read_prices.",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30).optional() },
    pending: "Rút gọn kịch bản",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers }, host) {
      const ordered = await board.orderedScripts(host.sessionId);
      const budget = await batchBudget(host.sessionId);
      if (!budget) throw new Error("Series chưa có ngân sách; đặt bằng set_budget.");
      const overByLength = budget.lines.filter((l) => l.over && !l.exact).map((l) => l.scriptId);
      const asked = numbers
        ? (await pick(host.sessionId, numbers)).scripts.map((s) => s.id)
        : overByLength;
      if (!asked.length) return "Không có kịch bản nào vượt ngân sách theo độ dài.";
      const numbersOf = (ids: readonly string[]) => list(ids.map((id) => numberOf(ordered, id)));
      host.label(`Rút gọn ${numbersOf(asked)}`);
      const report = await shortenScripts(host.sessionId, asked, host.log);
      const after = await board.orderedScripts(host.sessionId);
      const versioned = new Set(report.newVersions.map((v) => v.sourceId));
      const inPlace = report.shortened.filter((id) => !versioned.has(id));
      const newVersions = report.newVersions.map(
        (v) => `#${numberOf(ordered, v.sourceId)} trên bản mới #${numberOf(after, v.versionId)}`,
      );
      return [
        inPlace.length ? `Đã rút gọn tại chỗ ${numbersOf(inPlace)}.` : "",
        newVersions.length
          ? `Đã có video nên rút gọn trên bản mới, bản cũ giữ nguyên: ${newVersions.join(", ")}.`
          : "",
        report.notShortened.length
          ? `${numbersOf(report.notShortened)} chưa rút gọn được (không ngắn hơn được); báo người dùng.`
          : "",
        "Không tự dàn dựng lại. Xem giá mới bằng read_prices.",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "keep_over_budget",
    description:
      "Người dùng đồng ý cho một video đã dàn dựng được vượt ngân sách, như nút Giữ nguyên. Cũng dùng cho video bắt đầu trước khi có ngân sách mà phần đã chi cộng phần còn lại vượt. Miễn phí, chưa tạo gì; sau đó video tạo được bằng make_videos với giá của nó (trần là đã chi cộng giá còn lại, cộng phần dự phòng). Chỉ gọi khi người dùng nói rõ.",
    shape: { number: z.number().int().min(1) },
    pending: "Giữ nguyên",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(`Giữ nguyên #${number}`);
      const kept = await video.keepOverBudget(host.sessionId, script.id);
      return kept
        ? `Video #${number} được giữ nguyên dù vượt ngân sách. Tạo bằng make_videos; trần là tổng giá của nó cộng phần dự phòng.`
        : `Video #${number} chưa dàn dựng, đang tạo hoặc đã có trần nên không đổi gì.`;
    },
  }),

  define({
    name: "add_scripts",
    description:
      "Thêm kịch bản mới. Bạn lập tiêu đề và hook cho từng kịch bản; người viết sẽ viết lời thoại song song. Chờ đến khi viết xong. Ứng dụng tự gán sản phẩm cho đề tài để trống product: theo sản phẩm series đang chọn, nếu không thì theo tỉ lệ của đợt hoặc chia đều các sản phẩm của series (series một sản phẩm thì mọi kịch bản có sản phẩm đó). Kết quả liệt kê sản phẩm của từng kịch bản; khi tóm tắt cho người dùng, dùng đúng tên sản phẩm đó.",
    shape: {
      topics: z
        .array(
          z.object({
            title: z.string().min(1).describe(writer.TITLE_RULE),
            hook: z.string().min(1).describe(writer.HOOK_RULE),
            product: z
              .string()
              .optional()
              .describe(
                'Để trống, trừ khi trong yêu cầu này người dùng nêu sản phẩm (bằng @handle hoặc tên: đặt cho mọi đề tài theo đó) hoặc nói video không có sản phẩm ("không"). Ứng dụng tự gán sản phẩm. Không tự ý gửi "không", kể cả khi định hướng series nói một số tập không có sản phẩm',
              ),
          }),
        )
        .min(1)
        .max(writer.MAX_COUNT),
      direction: z.string().optional().describe("Yêu cầu chung cho người viết"),
      target_seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC).optional(),
    },
    pending: "Lập đề tài",
    cost: "own-ai",
    reach: "chat-and-outside",
    async run({ topics, direction, target_seconds }, host) {
      const { ws, series } = await seriesOf(host.sessionId);
      const given = topics.map((t) =>
        t.product === undefined ? undefined : (productArg(ws.assets, t.product)?.id ?? null),
      );
      await board.joinSeries(series, given);
      host.label(`Viết ${topics.length} kịch bản mới`);
      const outcome = await unlessStopped(
        host,
        board.agentAdd(
          host.sessionId,
          {
            topics: topics.map((t, i) => ({
              title: t.title,
              hook: t.hook,
              ...(given[i] !== undefined ? { productId: given[i] } : {}),
            })),
            direction: direction?.trim() ?? "",
            targetSec: clampTarget(target_seconds),
          },
          host.log,
        ),
      );
      if (outcome === STOPPED) return "Người dùng đã dừng. Các thẻ đang viết sẽ tự viết xong.";
      const { written, failed } = outcome;
      const ordered = await board.orderedScripts(host.sessionId);
      const fallbackSec = seriesTargetSec(series);
      const productName = (s: Script) =>
        ws.assets.find((a) => a.id === s.productIds[0])?.name ?? "không sản phẩm";
      const lines = written.map(
        (s) =>
          `#${numberOf(ordered, s.id)} ${s.title} (~${seconds(s, fallbackSec)} giây, ${productName(s)})`,
      );
      return `Đã viết ${written.length} kịch bản:\n${lines.join("\n")}${
        failed
          ? `\n${failed} kịch bản chưa viết được (người dùng có thể bấm Thử lại trong menu của kịch bản).`
          : ""
      }`;
    },
  }),

  define({
    name: "rewrite_scripts",
    description:
      "Sửa nhiều kịch bản cùng lúc bằng người viết, song song, theo một yêu cầu sửa rõ ràng. Dùng cho sửa lớn hoặc từ 3 kịch bản trở lên. Người viết giữ độ dài lời như cũ; chỉ đặt target_seconds khi người dùng muốn viết lại lời cho vừa một độ dài. Đổi độ dài hay nhịp mà không đổi lời: set_length.",
    shape: {
      numbers: z.array(z.number().int().min(1)).optional().describe("Bỏ trống khi all = true"),
      all: z.boolean().optional(),
      instruction: z.string().min(1),
      target_seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC).optional(),
    },
    pending: "Sửa kịch bản",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers, all, instruction, target_seconds }, host) {
      const ordered = await board.orderedScripts(host.sessionId);
      const scripts = all ? ordered : (await pick(host.sessionId, numbers ?? [])).scripts;
      if (scripts.length === 0) return "Không có kịch bản nào để sửa.";
      host.label(`Sửa ${scripts.length} kịch bản`);
      const result = await unlessStopped(
        host,
        board.agentRewrite(
          host.sessionId,
          scripts,
          instruction,
          clampTarget(target_seconds),
          host.log,
        ),
      );
      if (result === STOPPED) return "Người dùng đã dừng. Các kịch bản đang sửa sẽ tự sửa xong.";
      const after = await board.orderedScripts(host.sessionId);
      const fallbackSec = await fallbackSecOf(host.sessionId);
      const changed = result.changed.map(
        (s) => `#${numberOf(after, s.id)} (~${seconds(s, fallbackSec)} giây)`,
      );
      return [
        changed.length ? `Đã sửa: ${changed.join(", ")}.` : "Không kịch bản nào cần sửa.",
        result.same ? `${result.same} kịch bản không cần đổi.` : "",
        result.failed ? `${result.failed} kịch bản chưa sửa được.` : "",
        result.copied
          ? `${result.copied} kịch bản đã có video nên được sửa trên bản mới (bản gốc giữ nguyên); báo người dùng một câu.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "set_product_mix",
    description:
      "Đặt tỉ lệ sản phẩm cho các kịch bản SẮP viết của đợt này (add_scripts tự chia sản phẩm theo tỉ lệ và theo những gì đã có trên bảng). Kịch bản đã có không đổi; muốn đổi thì dùng assign_products. Tổng phải là 100. Gửi products rỗng để bỏ tỉ lệ (các sản phẩm của series được chia đều). Tỉ lệ không áp dụng khi series đã chọn một sản phẩm hoặc không có sản phẩm cho kịch bản mới.",
    shape: {
      products: z
        .array(
          z.object({
            product: z.string().describe("@handle sản phẩm"),
            percent: z.number().int().min(1).max(100),
          }),
        )
        .max(12),
    },
    pending: "Đặt tỉ lệ sản phẩm",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ products }, host) {
      host.label("Đặt tỉ lệ sản phẩm");
      const { assets } = await getWorkspace();
      const mix = products.map((p) => {
        const product = productArg(assets, p.product);
        if (!product) throw new Error('Tỉ lệ chỉ gồm sản phẩm, không có "không"');
        return { productId: product.id, share: p.percent };
      });
      const problem = mixProblem(mix, () => true);
      if (problem) throw new Error(problem);
      await updateSession({
        id: host.sessionId,
        settings: { productMix: mix.length ? mix : null },
      });
      if (!mix.length) return "Đã bỏ tỉ lệ sản phẩm; các sản phẩm của series sẽ được chia đều.";
      const name = (id: string) => assets.find((a) => a.id === id)?.name ?? id;
      return `Đã lưu tỉ lệ: ${mix.map((e) => `${name(e.productId)} ${e.share}%`).join(", ")}. Áp dụng cho kịch bản viết sau; kịch bản đã có không đổi.`;
    },
  }),

  define({
    name: "assign_products",
    description:
      'Đổi sản phẩm của kịch bản đang có, mỗi video một sản phẩm. Người viết chỉ sửa những câu nhắc hoặc tả sản phẩm và phần dàn dựng về sản phẩm; mọi câu khác giữ nguyên. Kịch bản [đã có video] được đổi trên bản mới. product là @handle hoặc "không". Chờ đến khi sửa xong.',
    shape: {
      assignments: z
        .array(
          z.object({
            number: z.number().int().min(1),
            product: z.string().describe('@handle sản phẩm, hoặc "không"'),
          }),
        )
        .min(1)
        .max(30),
    },
    pending: "Đổi sản phẩm",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ assignments }, host) {
      const { scripts } = await pick(
        host.sessionId,
        assignments.map((a) => a.number),
      );
      const { assets } = await getWorkspace();
      const targets = assignments.map((a, i) => ({
        number: a.number,
        script: scripts[i] as Script,
        product: productArg(assets, a.product),
      }));
      host.label(`Đổi sản phẩm ${list(assignments.map((a) => a.number))}`);
      const results = await unlessStopped(
        host,
        Promise.all(
          targets.map(async (t) => {
            try {
              return {
                ...t,
                change: await setProduct(
                  host.sessionId,
                  t.script.id,
                  t.product?.id ?? null,
                  host.log,
                ),
              };
            } catch (error) {
              return { ...t, error: reasonFor(host, error) };
            }
          }),
        ),
      );
      if (results === STOPPED) return "Người dùng đã dừng. Các kịch bản đang sửa sẽ tự sửa xong.";
      const after = await board.orderedScripts(host.sessionId);
      return results
        .map((r) => {
          const to = r.product?.name ?? "không sản phẩm";
          if ("error" in r) return `#${r.number}: chưa đổi được (${r.error}).`;
          if (!r.change) return `#${r.number} đã là ${to}.`;
          const where = r.change.copied
            ? `đã có video nên đổi trên bản mới #${numberOf(after, r.change.script.id)}`
            : `#${r.number}`;
          const what = [
            r.change.changedLines ? `${r.change.changedLines} câu` : "",
            r.change.stagingChanged ? "dàn dựng" : "",
          ].filter(Boolean);
          return `${where} → ${to}: sửa ${what.join(" và ") || "không câu nào"}.`;
        })
        .join("\n");
    },
  }),

  define({
    name: "delete_scripts",
    description: "Xóa kịch bản khỏi bảng (người dùng hoàn tác được).",
    shape: { numbers: z.array(z.number().int().min(1)).min(1) },
    pending: "Xóa kịch bản",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers }, host) {
      const { scripts } = await pick(host.sessionId, numbers);
      host.label(`Xóa ${list(numbers)}`);
      const kept = await board.agentDelete(
        host.sessionId,
        scripts.map((s) => s.id),
        host.log,
      );
      const deleted = numbers.filter((_, i) => !kept.includes(scripts[i]?.id ?? ""));
      const keptNumbers = numbers.filter((_, i) => kept.includes(scripts[i]?.id ?? ""));
      return [
        deleted.length ? `Đã xóa ${list(deleted)}.` : "",
        keptNumbers.length
          ? `${list(keptNumbers)} đã có video nên không xóa; người dùng tự xóa trên bảng nếu muốn.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "read_video",
    description:
      "Đọc video (hoặc dàn dựng) của một kịch bản: trạng thái, lời thoại đánh số câu, khung hình, và từng cảnh (loại cảnh, ai trên hình, phần lời thoại, người xem thấy gì, mô tả hình, ý người dùng đã lưu). Luôn gọi trước khi đề xuất sửa video.",
    shape: { number: z.number().int().min(1) },
    pending: "Xem video",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run({ number }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      host.label(`Xem video #${number}`);
      const job = await video.jobFor(host.sessionId, (scripts[0] as Script).id);
      if (!job || stagedWithoutPlace(job)) return `#${number} chưa có video.`;
      return describeVideo(
        number,
        job,
        (await getWorkspace()).assets,
        await video.stagingOf(host.sessionId, (scripts[0] as Script).id),
        host.outside,
      );
    },
  }),

  define({
    name: "direct_video",
    description: `Lưu ý người dùng về cách quay một cảnh hay cả video TRƯỚC khi video tốn tiền, rồi dàn dựng lại kịch bản đó một lần miễn phí (khoảng một phút) sau khi bạn trả lời xong, giữ mọi ý đã lưu. Dùng khi người dùng nói video nên trông thế nào mà chưa có các cảnh chính. shot: số cảnh trong dàn dựng hiện tại (read_scripts hoặc read_video); bỏ trống là cho cả video. want: ý người dùng, bằng lời của họ, ngắn. Gộp một cảnh vào cảnh bên cạnh: lưu want đúng nguyên câu "${MERGE_WISH.previous}" (cảnh đầu video: "${MERGE_WISH.next}"); xóa cảnh cùng lời thoại của nó là sửa kịch bản, không phải direct_video. Sau khi có các cảnh chính thì dùng propose_video_fix.`,
    shape: {
      number: z.number().int().min(1),
      shot: z.number().int().min(1).optional().describe("Số cảnh; bỏ trống là cho cả video"),
      want: z.string().min(1).max(300).describe("Ý người dùng cho lúc đó, bằng lời của họ"),
    },
    pending: "Lưu ý dàn dựng",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number, shot, want }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(shot ? `Dàn dựng #${number}, cảnh ${shot}` : `Dàn dựng #${number}`);
      const job = await video.jobFor(host.sessionId, script.id);
      const { status } = await video.stagingOf(host.sessionId, script.id);
      if (status !== "started") await video.assertHasPlace(host.sessionId);
      let words: string | undefined;
      if (shot) {
        if (!job?.plan || stagedWithoutPlace(job))
          return `#${number} chưa có dàn dựng; bỏ shot để lưu ý cho cả video.`;
        words = job.shots[shot - 1]?.text;
        if (!words) return `Dàn dựng của #${number} có ${job.shots.length} cảnh.`;
      }
      try {
        await video.direct(host.sessionId, script.id, { ...(words ? { words } : {}), want });
        await video.askToStage(host.sessionId, [script.id]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message === "Video đã bắt đầu tạo") {
          return `Video #${number} đã bắt đầu tạo nên không dàn dựng lại được. Sau khi có các cảnh chính, dùng propose_video_fix.`;
        }
        throw error;
      }
      return `Đã lưu. #${number} sẽ được dàn dựng lại theo ý này ${stagingStarts(host)} (miễn phí, khoảng một phút). Trả lời một câu ngắn và chỉ chỗ xem, ví dụ: "Đang dàn dựng lại #${number}, xem ở bước Dàn dựng."`;
    },
  }),

  define({
    name: "stage_scripts",
    description:
      'Dàn dựng các kịch bản theo số: chia cảnh và lên cách quay cho lời thoại hiện tại. Miễn phí, mỗi kịch bản khoảng một phút. CHỈ gọi khi người dùng yêu cầu (ví dụ "dàn dựng #2", "cập nhật dàn dựng #2", "dàn dựng lại #2"); không bao giờ tự gọi sau khi sửa kịch bản. Kịch bản đã có dàn dựng đúng với lời hiện tại thì bỏ qua, trừ khi again là true ("dàn dựng lại" từ đầu). Chạy sau khi bạn trả lời xong. Video đã bắt đầu tạo thì không dàn dựng lại được.',
    shape: {
      numbers: z.array(z.number().int().min(1)).min(1).max(30),
      again: z.boolean().optional().describe("true: dàn dựng lại từ đầu cả khi đã đúng"),
    },
    pending: "Dàn dựng",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers, again }, host) {
      const { scripts } = await pick(host.sessionId, numbers);
      host.label(`Dàn dựng ${list(numbers)}`);
      const picked = await Promise.all(
        scripts.map(async (script, i) => ({
          script,
          number: numbers[i] as number,
          status: (await video.stagingOf(host.sessionId, script.id)).status,
        })),
      );
      const numbersOf = (rows: typeof picked) => list(rows.map((r) => r.number));
      const unwritten = picked.filter((r) => !stageable(r.script));
      const started = picked.filter((r) => r.status === "started");
      const current = picked.filter((r) => !again && r.status === "ready");
      const asked = picked.filter(
        (r) => !unwritten.includes(r) && !started.includes(r) && !current.includes(r),
      );
      await video.askToStage(
        host.sessionId,
        asked.map((r) => r.script.id),
        again === true,
      );
      return [
        asked.length
          ? `${numbersOf(asked)} sẽ được dàn dựng ${stagingStarts(host)} (miễn phí, khoảng một phút mỗi kịch bản).`
          : "",
        current.length ? `${numbersOf(current)} đã có dàn dựng đúng với lời hiện tại.` : "",
        started.length ? `${numbersOf(started)} đã bắt đầu tạo video nên không dàn dựng lại.` : "",
        unwritten.length ? `${numbersOf(unwritten)} chưa có lời thoại xong để dàn dựng.` : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "propose_video_fix",
    description: `Đề xuất sửa một video. Công cụ tính giá và hiện đề xuất kèm nút cho người dùng; KHÔNG tự chạy. Chỉ phần bị đổi được tạo lại. Các thay đổi: ${FIX_CHANGES_TEXT}`,
    shape: {
      number: z.number().int().min(1),
      summary: z
        .string()
        .min(1)
        .max(120)
        .describe("Một câu ngắn bằng ngôn ngữ của người dùng: sẽ sửa gì"),
      changes: z.array(changeShape).min(1).max(8),
    },
    pending: "Tính cách sửa",
    cost: "spends",
    async run({ number, summary, changes }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(`Tính cách sửa video #${number}`);
      const job = await video.jobFor(host.sessionId, script.id);
      if (!job) return `#${number} chưa có video nên chưa có gì để sửa.`;
      if (job.packedAt) return `${PACKED_NO_FIX}.`;
      if (!canFix(job) && !refusedLinesRewordable(job))
        return `Video #${number} ${STATUS[job.status]}.`;
      const fixes = toChanges(changes, job, (await getWorkspace()).assets, script);
      const title = wordsTitle(fixes);
      if (title) host.label(`${title}, video #${number}`);
      const price = await video.priceFix(host.sessionId, script.id, fixes);
      host.proposeFix({
        scriptId: script.id,
        summary: summary.trim(),
        changes: fixes,
        priceUsd: price.priceUsd,
        shots: price.shots,
        stills: price.stills,
        ...(title ? { scenes: price.scenes } : {}),
        rev: price.rev,
      });
      await rememberFix(host, script, job, { summary, changes, priceUsd: price.priceUsd });
      const earlier = await recentFeedback(job.seriesId, true);
      return `Đã hiện đề xuất kèm nút cho người dùng: ${title ? `${title}, ` : ""}tạo lại ${remadeParts(fixes, price)}, giá ${
        price.priceUsd > 0 ? `khoảng ${formatCost(price.priceUsd)}` : "miễn phí"
      }. Chưa có gì được tạo lại; người dùng tự giữ nút để đồng ý. Trả lời một câu ngắn, không nhắc lại giá, rồi hỏi ghi nhớ bằng offer_choices.${
        earlier
          ? `\n\nGóp ý trước đây trong series (nếu giống góp ý này, nói một câu là đã gặp trước đây):\n${earlier}`
          : ""
      }`;
    },
  }),

  define({
    name: "draft_line_words",
    description:
      "Lưu lời mới cho một câu của video đã xong mà chưa làm lại gì, đúng như người dùng gõ vào ô Lời thoại của cảnh ở bước Video. Miễn phí, không đổi video, kịch bản hay dàn dựng. Trả về các cảnh sẽ làm lại và giá ước tính cho mọi câu đang chờ; người dùng giữ nút ở cảnh đó để làm. line là số câu như read_video. text là nguyên văn cả câu mới; text trống thì bỏ lời đang chờ của câu đó.",
    shape: {
      number: z.number().int().min(1),
      line: z.number().int().min(1),
      text: z.string().max(600),
    },
    pending: "Lưu lời mới",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number, line, text }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(`Lưu lời câu ${line}, video #${number}`);
      const job = await video.jobFor(host.sessionId, script.id);
      if (!job) return `#${number} chưa có video.`;
      if (job.packedAt) return `${PACKED_NO_FIX}.`;
      if (!job.lines[line - 1]) return `Video #${number} có ${job.lines.length} câu.`;
      if (!lineWordsDraftable(job, line - 1)) {
        return `Chỉ đổi lời được trên video đã xong hoặc ở câu bị từ chối; video #${number} ${STATUS[job.status]}.`;
      }
      const saved = await video.draftWords(host.sessionId, script.id, line - 1, text);
      const drafts = waitingDrafts(saved);
      if (!drafts.length) return `#${number} không còn lời nào chờ làm lại.`;
      const waiting = drafts.map((d) => `câu ${d.line + 1}: ${d.text}`).join("\n");
      const changes: FixChange[] = drafts.map((d) => ({
        op: "change_words",
        line: d.line,
        text: d.text,
      }));
      const next = host.outside
        ? "Muốn làm ngay: báo giá cho người dùng, họ đồng ý thì gọi fix_video với change_words."
        : "Muốn làm ngay: propose_video_fix với change_words.";
      try {
        const price = await video.priceFix(host.sessionId, script.id, changes);
        return `Đã lưu. Lời chờ làm lại của #${number}:\n${waiting}\nNgười dùng mở một cảnh của câu đó ở bước Video rồi giữ nút: làm lại ${scenesText(price.scenes)}, khoảng ${formatCost(price.priceUsd)}. Chưa có gì được làm lại. ${next}`;
      } catch (error) {
        return `Đã lưu lời chờ của #${number}:\n${waiting}\nNhưng chưa làm lại được: ${outsideError(error instanceof Error ? error.message : String(error))}.`;
      }
    },
  }),

  define({
    name: "list_videos",
    description:
      "Tiến độ các video trong phiên: từng kịch bản đang ở đâu (chưa dàn dựng, đã dàn dựng, đang chờ, đang tạo, dừng chờ duyệt các cảnh chính, đã dừng, lỗi, xong), đã dùng bao nhiêu tiền và còn khoảng bao nhiêu. Chi tiết một video: read_video.",
    shape: {},
    pending: "Xem tiến độ video",
    cost: "free",
    reach: "outside",
    readOnly: true,
    async run(_args, host) {
      const ordered = await board.orderedScripts(host.sessionId);
      const places = await seriesPlaceOf(host.sessionId);
      const { series } = await seriesOf(host.sessionId);
      const picked = seriesPickedModels(series);
      const rows = await Promise.all(
        ordered.filter(stageable).map(async (script) => {
          const number = numberOf(ordered, script.id);
          const job = await video.jobFor(host.sessionId, script.id);
          const staging = await video.stagingOf(host.sessionId, script.id);
          const state =
            job && !stagedWithoutPlace(job)
              ? videoStateLine(
                  followSeriesModels(job, picked),
                  script,
                  staging,
                  places,
                  series.budget?.usd,
                )
              : (STAGING_SHORT[staging.status] ?? "chưa dàn dựng");
          const spent = job ? spentUsd(job) : 0;
          return {
            spent,
            review:
              job?.status === "review" &&
              !ceilingWait(job) &&
              !waitsForBudgetChoice(job, series.budget?.usd)
                ? number
                : null,
            line: `#${number} "${script.title}": ${state}${spent > 0 ? `; đã dùng ${moneyText(paidSoFar(job as VideoJob))}` : ""}`,
          };
        }),
      );
      if (!rows.length) return "Phiên này chưa có kịch bản nào có lời thoại.";
      const total = rows.reduce((n, r) => n + r.spent, 0);
      const waiting = rows.flatMap((r) => (r.review ? [r.review] : []));
      const { session } = await board.findSession(host.sessionId);
      return [
        orderOpen(session.order) ? openOrderLine(session.order) : "",
        rows.map((r) => r.line).join("\n"),
        total > 0 ? `Cả phiên đã dùng khoảng ${formatCost(total)}.` : "",
        waiting.length ? `${list(waiting)} ${PAUSE_HINT}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    },
  }),

  define({
    name: "make_videos",
    description:
      "Tạo video cho các kịch bản đã dàn dựng đúng với lời hiện tại, như nút Tạo video trong M5 Studio; cũng là nút quay tiếp sau khi người dùng duyệt các cảnh chính, và tạo tiếp video đã dừng hoặc lỗi giữa chừng. TỐN TIỀN. Lần gọi đầu (không có quote) chỉ báo việc sẽ làm và giá, chưa làm gì: báo người dùng, và chỉ khi họ đồng ý mới gọi lại với quote. Video đầu tiên của series dừng sau các cảnh chính và giọng để duyệt (xem bằng view_scene_picture). Series có ngân sách thì mỗi video không tự chi quá trần; hết trần thì video chờ (continue_video).",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30) },
    pending: "Tạo video",
    cost: "spends",
    reach: "outside",
    async price({ numbers }, host) {
      const { session, starts, skipped, warnings } = await videoStarts(host.sessionId, numbers);
      if (!starts.length) {
        throw new Error(`Không có video nào bắt đầu được. ${skipped.join(". ")}.`);
      }
      return {
        what: [
          `Sẽ bắt đầu trong phiên ${session.name}:`,
          ...starts.map(startLine),
          skipped.length ? `Không bắt đầu: ${skipped.join(". ")}.` : "",
          warnings.length ? `Lưu ý cho người dùng: ${warnings.join(". ")}.` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        ...planOf(starts),
      };
    },
    async run({ numbers }, host) {
      const { starts, skipped } = await videoStarts(host.sessionId, numbers);
      assertPlanHolds(host.quoted, planOf(starts));
      host.label(`Tạo video ${list(starts.map((s) => s.number))}`);
      const toCommit = starts.filter((s) => s.commit).map((s) => s.script.id);
      if (toCommit.length) await commitToVideos(host.sessionId, toCommit, host.log.messageId);
      const started: VideoStart[] = [];
      const failed: string[] = [];
      for (const start of starts) {
        try {
          await video.start(host.sessionId, start.script.id);
          started.push(start);
        } catch (error) {
          host.notSpent?.(start.usd);
          failed.push(`#${start.number}: ${reasonFor(host, error)}`);
        }
      }
      if (!started.length) throw new Error(`Chưa bắt đầu được video nào. ${failed.join(". ")}`);
      const pausing = started.filter((s) => s.pauses).map((s) => s.number);
      return [
        `Đã bắt đầu ${list(started.map((s) => s.number))}, khoảng ${formatCost(started.reduce((n, s) => n + s.usd, 0))}. Người dùng thấy tiến độ và dừng được ở bước Video trong M5 Studio. Xem tiến độ bằng list_videos.`,
        pausing.length ? `${list(pausing)} ${PAUSE_HINT}` : "",
        failed.length ? `Chưa bắt đầu: ${failed.join(". ")}.` : "",
        skipped.length ? `Không bắt đầu: ${skipped.join(". ")}.` : "",
      ]
        .filter(Boolean)
        .join("\n");
    },
  }),

  define({
    name: "make_videos_from_scripts",
    description:
      "Tạo nhiều video một lần từ kịch bản viết xong chưa gửi làm video, như nút giữ ở bước Kịch bản trong M5 Studio: ứng dụng tự dàn dựng (trên Claude của người dùng) rồi tạo từng video, video đầu xong trước, không dừng để duyệt. TỐN TIỀN. Giá là mức tối đa (ước tính cộng thêm phần dự phòng cho kịch bản chưa dàn dựng); ứng dụng không bao giờ chi quá mức đó. Lần gọi đầu (không có quote) chỉ báo việc sẽ làm và giá: báo người dùng, chỉ khi họ đồng ý mới gọi lại với quote. numbers bỏ trống: mọi kịch bản viết xong chưa gửi. Xem tiến độ bằng list_videos.",
    shape: {
      numbers: z.array(z.number().int().min(1)).min(1).max(30).optional(),
    },
    pending: "Tạo video từ kịch bản",
    cost: "spends",
    needsOwnAi: true,
    reach: "outside",
    async price({ numbers }, host) {
      await assertNoOpenOrder(host.sessionId);
      const { plan, number, skipped } = await scriptsForOrder(host.sessionId, numbers);
      if (!plan.toMake.length) {
        throw new Error(
          `Không có kịch bản nào để tạo video.${skipped.length ? ` ${skipped.join(". ")}.` : ""}`,
        );
      }
      return {
        what: [
          `Sẽ dàn dựng rồi tạo ${plan.toMake.length} video trong phiên ${plan.session.name}:`,
          ...orderLines(plan, number),
          plan.price.exact
            ? `Cả lượt khoảng ${formatCost(plan.price.maxUsd)}.`
            : `Ước tính ${formatCost(plan.price.estimateUsd)}; tối đa ${formatCost(plan.price.maxUsd)}. Video không vừa mức tối đa sẽ chờ người dùng giữ nút ở bước Video.`,
          skipped.length ? `Không làm: ${skipped.join(". ")}.` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        ...orderPlanOf(plan),
      };
    },
    async run({ numbers }, host) {
      const { plan } = await scriptsForOrder(host.sessionId, numbers);
      assertPlanHolds(host.quoted, orderPlanOf(plan));
      const count = plan.toMake.length;
      host.label(`Tạo ${count} video từ kịch bản`);
      const reserved = quotedReservation();
      await orderVideos(
        host.sessionId,
        plan.toMake.map((s) => s.id),
        plan.price.maxUsd,
        { outside: true, askingTurn: host.log.messageId, ...(reserved ? { reserved } : {}) },
      );
      return `Đã nhận ${count} video, tối đa ${formatCost(plan.price.maxUsd)}. Dàn dựng đã bắt đầu; video tự tạo sau đó, video đầu xong trước. Phần không dùng tới được trả lại giới hạn mỗi ngày khi lượt xong. Người dùng thấy và dừng được ở bước Video. Xem tiến độ bằng list_videos.`;
    },
  }),

  define({
    name: "stop_video",
    description:
      "Dừng một video đang tạo, đang chờ, hoặc đang chờ ở trần ngân sách, như nút Dừng trong M5 Studio; không có number thì dừng tất cả, cả lượt đang dàn dựng (như nút Dừng tất cả). Miễn phí; phần đã gửi đi có thể vẫn bị tính. Tạo tiếp sau bằng make_videos.",
    shape: { number: z.number().int().min(1).optional() },
    pending: "Dừng video",
    cost: "free",
    reach: "outside",
    async run({ number }, host) {
      if (number === undefined) {
        host.label("Dừng tất cả");
        await stopOrder(host.sessionId);
        await video.stopAll(host.sessionId);
        return "Đã dừng tất cả. Kịch bản đã dàn dựng giữ dàn dựng của chúng.";
      }
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(`Dừng video #${number}`);
      const job = await video.jobFor(host.sessionId, script.id);
      if (job?.atCeiling) {
        await video.stopAtCeiling(host.sessionId, script.id);
        return `Đã dừng #${number}; video không chi thêm.`;
      }
      if (job && ceilingWait(job)) {
        return `Video #${number} đã dừng ở trần ngân sách và không chi thêm; chỉ tạo tiếp khi người dùng đồng ý (continue_video).`;
      }
      if (!job || !makingVideo(job)) return `Video #${number} không đang tạo.`;
      const owed = inFlightUsd(job);
      await video.stop(host.sessionId, script.id);
      return `Đã dừng #${number}.${owed > 0 ? ` Phần đã gửi đi vẫn có thể tính tối đa khoảng ${formatCost(owed)}.` : ""}`;
    },
  }),

  define({
    name: "fix_video",
    description: `Sửa một video đã xong hoặc đang dừng chờ duyệt các cảnh chính. Chỉ phần bị đổi được tạo lại; bản trước được giữ để người dùng quay lại (cả lời cũ). TỐN TIỀN. Lần gọi đầu (không có quote) chỉ báo việc sẽ làm và giá: báo người dùng, chỉ khi họ đồng ý mới gọi lại với quote. Luôn read_video trước. Các thay đổi: ${FIX_CHANGES_TEXT}`,
    shape: fixChangeShape,
    pending: "Sửa video",
    cost: "spends",
    reach: "outside",
    destructive: true,
    async price({ number, summary, changes }, host) {
      const fix = await fixToMake(host.sessionId, { number, changes });
      const title = wordsTitle(fix.fixes);
      return {
        what: `${title ? `${title}, video #${number}` : `Sửa video #${number}`}: ${summary.trim()}. Tạo lại ${remadeParts(fix.fixes, fix.price)}.`,
        ...fixPlanOf(fix),
      };
    },
    async run({ number, summary, changes }, host) {
      const fix = await fixToMake(host.sessionId, { number, changes });
      assertPlanHolds(host.quoted, fixPlanOf(fix));
      const { script, job, fixes, price } = fix;
      const title = wordsTitle(fixes);
      host.label(title ? `${title}, video #${number}` : `Sửa video #${number}`);
      await video.fix(host.sessionId, script.id, fixes, price.rev);
      await rememberFix(host, script, job, { summary, changes, priceUsd: price.priceUsd });
      return `Đã bắt đầu sửa #${number}: ${title ? `${title}, ` : ""}tạo lại ${remadeParts(fixes, price)}, khoảng ${formatCost(price.priceUsd)}. ${title ? "Kịch bản và dàn dựng đã theo lời mới. " : ""}Người dùng thấy ở bước Video và quay lại bản trước được ở đó. Xem tiến độ bằng list_videos.`;
    },
  }),

  define({
    name: "continue_video",
    description:
      "Cho một video đang chờ ở trần ngân sách chi thêm đúng phần còn thiếu để xong, như nút Tiếp tục ở thẻ video. TỐN TIỀN. Lần gọi đầu (không có quote) chỉ báo giá: báo người dùng, chỉ khi họ đồng ý mới gọi lại với quote. list_videos cho biết video nào đang chờ ở trần.",
    shape: { number: z.number().int().min(1) },
    pending: "Tạo tiếp video",
    cost: "spends",
    reach: "outside",
    async price({ number }, host) {
      const held = await heldAtCeilingOf(host.sessionId, number);
      return {
        what: `Video #${number} đã chi ${formatCost(held.spentUsd)}, trần ${formatCost(held.ceilingUsd)}; chi thêm ${formatCost(held.usd)} để xong (trần mới ${formatCost(held.ceilingUsd + held.usd)}).`,
        usd: held.usd,
        state: held.state,
      };
    },
    async run({ number }, host) {
      const held = await heldAtCeilingOf(host.sessionId, number);
      assertPlanHolds(host.quoted, { usd: held.usd, state: held.state });
      host.label(`Tạo tiếp video #${number}`);
      await video.continueAtCeiling(host.sessionId, held.scriptId, held.usd);
      return `Video #${number} tạo tiếp, thêm khoảng ${formatCost(held.usd)}; trần mới ${formatCost(held.ceilingUsd + held.usd)}. Xem tiến độ bằng list_videos.`;
    },
  }),

  define({
    name: "list_notes",
    description:
      "Danh sách ghi nhớ (sở thích người dùng đã lưu cho video sau) của series này và của mọi series, kèm id và lĩnh vực, cùng các góp ý sửa video gần đây trong series. Luôn gọi trước save_note để thay ghi nhớ trùng hoặc trái ý thay vì thêm mới.",
    shape: {},
    pending: "Xem ghi nhớ",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run(_args, host) {
      host.label("Xem ghi nhớ");
      const { ws, series } = await seriesOf(host.sessionId);
      const lines = (list: Note[] | undefined) =>
        list?.length
          ? list.map((n) => `- [${n.id}] (${n.area}) ${n.text}`).join("\n")
          : "(chưa có)";
      const feedback = await recentFeedback(series.id);
      return [
        `Mọi series (${ws.notes?.length ?? 0}/${MAX_NOTES}):\n${lines(ws.notes)}`,
        `Series này (${series.notes?.length ?? 0}/${MAX_NOTES}):\n${lines(series.notes)}`,
        feedback ? `Góp ý sửa video gần đây trong series:\n${feedback}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    },
  }),

  define({
    name: "save_note",
    description:
      "Lưu một ghi nhớ để mọi kịch bản và video SAU này tự làm theo (video đã có không đổi). Chỉ gọi khi người dùng đã chọn phạm vi. area: script (lời thoại, câu chuyện, cách xưng hô), picture (hình, cách ngồi, bố cục, góc máy, ánh sáng), voice (cách đọc; người viết thể hiện qua câu chữ và dấu câu), editing (nhịp, khoảng lặng, phụ đề). Có ghi nhớ trùng hoặc trái ý thì truyền replace_id của nó.",
    shape: {
      text: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "Một câu ngắn, ngôn ngữ của người dùng, nói điều cần làm (không nói điều đã sai)",
        ),
      area: z.enum(NOTE_AREAS as [Note["area"], ...Note["area"][]]),
      scope: z.enum(["series", "all"]).describe("series: series này; all: mọi series"),
      replace_id: z.string().optional(),
      script: z.number().int().min(1).optional().describe("Số kịch bản liên quan, nếu có"),
      words: z.string().max(400).optional().describe("Nguyên văn góp ý của người dùng, nếu có"),
    },
    pending: "Ghi nhớ",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ text, area, scope, replace_id, script, words }, host) {
      const { series } = await seriesOf(host.sessionId);
      const scriptId = script
        ? (await board.orderedScripts(host.sessionId))[script - 1]?.id
        : undefined;
      const { replaced } = await saveNote({
        seriesId: scope === "all" ? null : series.id,
        text,
        area,
        ...(replace_id ? { replaceId: replace_id } : {}),
        from: {
          sessionId: host.sessionId,
          ...(scriptId ? { scriptId } : {}),
          ...(words?.trim() ? { words: words.trim() } : {}),
        },
      });
      host.label(replaced ? "Cập nhật ghi nhớ" : "Đã ghi nhớ");
      return `${replaced ? "Đã thay ghi nhớ cũ" : "Đã lưu"} (${
        scope === "all" ? "mọi series" : "series này"
      }). Kịch bản và video tạo sau sẽ theo; cái đã có không đổi. Xác nhận bằng vài chữ.`;
    },
  }),

  define({
    name: "update_series_direction",
    description: `Sửa định hướng của series này: mọi kịch bản và video SAU này của series theo định hướng mới (cái đã có không đổi). Chỉ gọi khi người dùng đã chọn "Cả series". slot là mục cần sửa, text là toàn bộ nội dung mới của mục đó: viết lại cả mục, giữ ý cũ còn đúng, chép nguyên văn câu thoại mẫu người dùng đưa; text rỗng là bỏ mục đó. Các mục: people (từng nhân vật là ai, tính cách, cách nói, xưng hô với nhau thế nào; không tả ngoại hình), story (mỗi video kể chuyện gì, theo trình tự nào), tone (giọng điệu và mức độ, câu thoại mẫu), closing (câu kết lặp lại ở mọi video), look (hình ảnh và nhịp dựng), never (điều không được làm), other (yêu cầu khác không thuộc mục nào). product là cách nhắc sản phẩm: none (không nhắc), natural (nhắc tự nhiên trong câu chuyện), closing (giới thiệu ở cuối video). target_seconds là độ dài mặc định của video, như ô Độ dài ở trang series; series có ngân sách thì độ dài không vừa ngân sách bị từ chối kèm giá và ngân sách (giá từng độ dài xem bằng read_prices).`,
    shape: {
      slot: z.enum(GUIDE_SLOTS).optional(),
      text: z.string().max(GUIDE_LINE_MAX).optional().describe("Toàn bộ nội dung mới của mục"),
      product: z.enum(PRODUCT_MENTIONS).optional(),
      target_seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC).optional(),
    },
    pending: "Lưu vào series",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ slot, text, product, target_seconds }, host) {
      if ((slot === undefined) !== (text === undefined)) {
        throw new Error("slot và text phải đi cùng nhau");
      }
      if (slot === undefined && product === undefined && target_seconds === undefined) {
        throw new Error("Chưa có gì để sửa");
      }
      const { series } = await seriesOf(host.sessionId);
      const edit: GuideEdit = {
        ...(slot !== undefined && text !== undefined ? { lines: { [slot]: text } } : {}),
        ...(product ? { productMention: product } : {}),
        ...(target_seconds ? { targetSec: target_seconds } : {}),
      };
      const saved = await saveSeriesChange(series.id, () => ({ guide: edit }));
      host.label("Đã lưu vào series");
      return `Đã lưu vào định hướng series. Kịch bản và video tạo sau sẽ theo; cái đã có không đổi. Xác nhận bằng vài chữ.

Định hướng series hiện tại (thay cho phần Định hướng series trong lời nhắc):
${directionText(saved) || "(Chưa có định hướng.)"}`;
    },
  }),

  define({
    name: "remove_note",
    description: "Bỏ một ghi nhớ theo id (lấy từ list_notes) khi người dùng muốn quên nó.",
    shape: { id: z.string().min(1) },
    pending: "Bỏ ghi nhớ",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ id }, host) {
      host.label("Bỏ ghi nhớ");
      await removeNote(id);
      return "Đã bỏ ghi nhớ.";
    },
  }),

  define({
    name: "offer_choices",
    description:
      "Hiện vài lựa chọn dạng nút khi yêu cầu có nhiều hướng rõ ràng. Sau khi gọi, kết thúc lượt; lựa chọn của người dùng đến ở tin nhắn sau.",
    shape: {
      question: z.string().min(1).max(160),
      options: z.array(z.string().min(1).max(80)).min(2).max(6),
    },
    pending: "",
    cost: "free",
    async run({ question, options }, host) {
      host.offerChoices(question, options);
      return "Đã hiện các lựa chọn. Kết thúc lượt này, không viết thêm.";
    },
  }),
] as const;

export type ToolName = (typeof TOOLS)[number]["name"];

export const CHAT_TOOLS = TOOLS.filter(inChat);

export const SILENT_TOOLS = new Set<string>(["offer_choices"]);

export const pendingLabel = (name: string) =>
  TOOLS.find((t) => t.name === name)?.pending || "Đang làm";

export async function runTool(
  name: string,
  args: unknown,
  host: ToolHost,
): Promise<{ text: string; isError: boolean }> {
  const def = CHAT_TOOLS.find((t) => t.name === name);
  if (!def) return { text: `Không có công cụ ${name}`, isError: true };
  try {
    return { text: await def.execute(args, host), isError: false };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}
