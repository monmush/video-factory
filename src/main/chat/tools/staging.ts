import { z } from "zod";
import { PACKED_NO_FIX } from "../../../shared/archive";
import { formatCost } from "../../../shared/credits";
import type { Script } from "../../../shared/ipc";
import { scenesText, waitingDrafts } from "../../../shared/line-words";
import { MERGE_WISH } from "../../../shared/scene-actions";
import { stagedWithoutPlace } from "../../../shared/series-place";
import { stageable } from "../../../shared/staging-status";
import {
  canFix,
  type FixChange,
  lineWordsDraftable,
  refusedLinesRewordable,
} from "../../../shared/video-fix";
import { outsideError } from "../../agent/outside-policy";
import { getWorkspace } from "../../store";
import * as video from "../../video/runner";
import { define } from "./define";
import { list, pick, recentFeedback, stagingStarts } from "./helpers";
import {
  changeShape,
  FIX_CHANGES_TEXT,
  remadeParts,
  rememberFix,
  toChanges,
  wordsTitle,
} from "./video-changes";
import { describeVideo, STATUS } from "./video-text";

export const stagingTools = [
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
] as const;
