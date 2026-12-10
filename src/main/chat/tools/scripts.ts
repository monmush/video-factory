import { z } from "zod";
import {
  MAX_SCRIPT_LINES,
  MAX_TARGET_SEC,
  MIN_TARGET_SEC,
  scriptNumber,
} from "../../../shared/board";
import type { Script } from "../../../shared/ipc";
import { applyLineChanges, type LineChange } from "../../../shared/line-changes";
import {
  fasterThanBrisk,
  lengthFit,
  scriptPace,
  scriptSeconds,
  scriptTargetSec,
} from "../../../shared/pace";
import { missingProductProblem } from "../../../shared/product-mix";
import * as board from "../../board";
import * as writer from "../../script-writer";
import { getWorkspace } from "../../store";
import * as video from "../../video/runner";
import { define } from "./define";
import { fallbackSecOf, list, numberOf, pick, productArg, seconds, seriesOf } from "./helpers";
import { describePlan } from "./video-text";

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

const lineShape = z.object({
  speaker: z.string().describe("@handle của nhân vật"),
  text: z.string().min(1),
});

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

export const scriptTools = [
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
] as const;
