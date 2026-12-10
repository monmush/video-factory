import { appendFile } from "node:fs/promises";
import { z } from "zod";
import type { Asset, Script } from "../../../shared/ipc";
import { scenesText } from "../../../shared/line-words";
import type { PlannedShot } from "../../../shared/shot-plan";
import type { FixChange } from "../../../shared/video-fix";
import { frameFor, jobPhase, type VideoJob } from "../../../shared/video-job";
import * as board from "../../board";
import { dataFile } from "../../paths";
import type { ToolHost } from "./define";
import { key, named } from "./helpers";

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

export const changeShape = z.discriminatedUnion("op", [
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

export function toChanges(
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

export const rememberFix = (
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

const fixParts = (price: { stills: number; shots: number }) =>
  [price.stills ? `${price.stills} khung hình` : "", price.shots ? `${price.shots} cảnh` : ""]
    .filter(Boolean)
    .join(", ") || "phần ghép";

export const wordsTitle = (fixes: readonly FixChange[]) => {
  const lines = fixes.flatMap((c) => (c.op === "change_words" ? [c.line + 1] : []));
  return lines.length ? `Đổi lời câu ${lines.join(", ")}` : null;
};

export const remadeParts = (
  fixes: readonly FixChange[],
  price: { stills: number; shots: number; scenes: number[] },
) => (wordsTitle(fixes) && price.scenes.length ? scenesText(price.scenes) : fixParts(price));

export const FIX_CHANGES_TEXT =
  "redo_shot (quay lại một cảnh; cảnh speaker thì tạo lại đoạn lời nói của nó; cảnh wide/detail thì vẽ lại khung hình của nó), redo_still (vẽ lại khung hình toàn cảnh hoặc của một nhân vật, kéo theo mọi cảnh dùng nó), replace_line (đổi thứ người xem thấy trong một câu thoại), change_words (đổi chữ của một hay nhiều câu thoại của video đã xong, cùng người nói, cùng vị trí: chỉ đoạn lời có chữ đổi được tạo lại, kịch bản và dàn dựng theo lời mới, cùng kịch bản, không có bản mới; cũng là cách duy nhất để video lỗi có câu bị từ chối tạo tiếp: lời mới giữ ý, giọng điệu và gần bằng số âm tiết, không chê bai ngoại hình hay xúc phạm ai, rồi video tạo tiếp phần còn lại).";
