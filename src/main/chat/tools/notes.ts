import { z } from "zod";
import { MAX_TARGET_SEC, MIN_TARGET_SEC } from "../../../shared/board";
import { MAX_NOTES, NOTE_AREAS, type Note } from "../../../shared/notes";
import {
  directionText,
  GUIDE_LINE_MAX,
  GUIDE_SLOTS,
  type GuideEdit,
  PRODUCT_MENTIONS,
} from "../../../shared/series-guide";
import * as board from "../../board";
import { saveSeriesChange } from "../../series-actions";
import { removeNote, saveNote } from "../../store";
import { define } from "./define";
import { recentFeedback, seriesOf } from "./helpers";

export const noteTools = [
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
