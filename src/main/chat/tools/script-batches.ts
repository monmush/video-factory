import { z } from "zod";
import { clampTarget, MAX_TARGET_SEC, MIN_TARGET_SEC } from "../../../shared/board";
import type { Script } from "../../../shared/ipc";
import { mixProblem } from "../../../shared/product-mix";
import { seriesTargetSec } from "../../../shared/series-guide";
import * as board from "../../board";
import { setProduct } from "../../product-change";
import * as writer from "../../script-writer";
import { getWorkspace, updateSession } from "../../store";
import { define, STOPPED, unlessStopped } from "./define";
import {
  fallbackSecOf,
  list,
  numberOf,
  pick,
  productArg,
  reasonFor,
  seconds,
  seriesOf,
} from "./helpers";

export const scriptBatchTools = [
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
] as const;
