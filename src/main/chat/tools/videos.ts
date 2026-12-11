import { z } from "zod";
import { PACKED_NO_FIX } from "../../../shared/archive";
import { seriesPickedModels } from "../../../shared/cost/budget";
import { waitsForBudgetChoice } from "../../../shared/cost/budget-batch";
import { ceilingWait } from "../../../shared/cost/ceiling";
import { spentUsd } from "../../../shared/cost/charges";
import { inFlightUsd } from "../../../shared/cost/estimate";
import { moneyText, paidSoFar } from "../../../shared/cost/table";
import { formatCost } from "../../../shared/credits";
import type { Script } from "../../../shared/ipc";
import { orderOpen } from "../../../shared/make-order";
import { makingVideo } from "../../../shared/paid-work";
import { stagedWithoutPlace } from "../../../shared/series-place";
import { stageable } from "../../../shared/staging-status";
import { canFix, refusedLinesRewordable } from "../../../shared/video-fix";
import { followSeriesModels, type VideoJob } from "../../../shared/video-job";
import { quotedReservation } from "../../agent/outside-work";
import { assertPlanHolds } from "../../agent/quotes";
import * as board from "../../board";
import { commitToVideos } from "../../commit-videos";
import { assertNoOpenOrder, orderVideos, stopOrder } from "../../make-order";
import { getWorkspace } from "../../store";
import * as video from "../../video/runner";
import { define } from "./define";
import { list, numberOf, pick, reasonFor, seriesOf } from "./helpers";
import {
  changeShape,
  FIX_CHANGES_TEXT,
  remadeParts,
  rememberFix,
  toChanges,
  wordsTitle,
} from "./video-changes";
import {
  openOrderLine,
  orderLines,
  orderPlanOf,
  PAUSE_HINT,
  planOf,
  STAGING_SHORT,
  scriptsForOrder,
  seriesPlaceOf,
  startLine,
  type VideoStart,
  videoStarts,
  videoStateLine,
} from "./video-starts";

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
  const held = job && ceilingWait(job, video.clipRatesNow());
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

export const videoTools = [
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
              !ceilingWait(job, video.clipRatesNow()) &&
              !waitsForBudgetChoice(job, series.budget?.usd, video.clipRatesNow())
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
      if (job && ceilingWait(job, video.clipRatesNow())) {
        return `Video #${number} đã dừng ở trần ngân sách và không chi thêm; chỉ tạo tiếp khi người dùng đồng ý (continue_video).`;
      }
      if (!job || !makingVideo(job)) return `Video #${number} không đang tạo.`;
      const owed = inFlightUsd(job, video.clipRatesNow());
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
] as const;
