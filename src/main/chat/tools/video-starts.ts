import { seriesPickedModels } from "../../../shared/cost/budget";
import {
  fitsByStagingAgain,
  priceWithSpentUsd,
  waitsForBudgetChoice,
} from "../../../shared/cost/budget-batch";
import { withCeilingFromBudget } from "../../../shared/cost/budget-start";
import { ceilingWait, committedUsd } from "../../../shared/cost/ceiling";
import { spentUsd } from "../../../shared/cost/charges";
import { costToFinishUsd, holdPriceUsd, unknownPriceSteps } from "../../../shared/cost/estimate";
import { formatCost } from "../../../shared/credits";
import { failedUnpaid } from "../../../shared/edit-in-place";
import type { Asset, Script } from "../../../shared/ipc";
import { type LeftOutWhy, unsettledIds, type VideoOrder } from "../../../shared/make-order";
import { makingVideo } from "../../../shared/paid-work";
import {
  type Blocker,
  committedIds,
  type ReadyCheck,
  readyCheck,
} from "../../../shared/ready-check";
import { refusedLineRefusal, refusedLines } from "../../../shared/refused-words";
import { seriesTargetSec } from "../../../shared/series-guide";
import {
  PLACE_GONE,
  placeNeededButGone,
  type SeriesPlaces,
  seriesPlaces,
} from "../../../shared/series-place";
import { readyToMake, type StagingStatus } from "../../../shared/staging-status";
import {
  doneShots,
  followSeriesModels,
  onlyRefusedLinesLeft,
  stopsForPreview,
  type VideoJob,
  waitLine,
} from "../../../shared/video-job";
import { outsideError } from "../../agent/outside-policy";
import * as board from "../../board";
import { type OrderPlan, planOrder } from "../../make-order";
import * as video from "../../video/runner";
import { numberOf, pick } from "./helpers";
import type { Staging } from "./video-text";

const START_STEP = {
  preview: "tạo các cảnh chính và giọng rồi dừng để người dùng duyệt",
  whole: "tạo video",
  afterReview: "quay tiếp sau khi người dùng duyệt",
  resume: "tạo tiếp phần còn lại",
} as const;

export interface VideoStart {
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

export const STAGING_SHORT: Partial<Record<StagingStatus, string>> = {
  none: "chưa dàn dựng (stage_scripts)",
  staging: "đang dàn dựng, chờ xong rồi thử lại",
  failed: "dàn dựng bị lỗi (stage_scripts)",
  outdated: "dàn dựng cũ (stage_scripts)",
};

function atCeilingText(job: VideoJob): string | null {
  const wait = ceilingWait(job, video.clipRatesNow());
  if (!wait) return null;
  return `đang chờ ở trần ngân sách ${formatCost(job.ceilingUsd ?? 0)} (đã chi ${formatCost(spentUsd(job))}), cần thêm ${formatCost(wait.neededUsd)} để xong; hỏi người dùng rồi continue_video, hoặc stop_video để thôi`;
}

const OVER_BUDGET_WAYS =
  "chưa tạo; fit_to_budget để đưa về ngân sách, hoặc keep_over_budget nếu người dùng đồng ý giữ nguyên";

const STARTED_OVER_BUDGET_WAY =
  "chưa tạo tiếp; video đã bắt đầu nên không đưa về ngân sách được, chỉ keep_over_budget nếu người dùng đồng ý giữ nguyên";

function overBudgetText(job: VideoJob, budgetUsd: number): string {
  const rates = video.clipRatesNow();
  const total = formatCost(priceWithSpentUsd(job, rates));
  return fitsByStagingAgain(job)
    ? `vượt ngân sách (${total} trên ${formatCost(budgetUsd)}), ${OVER_BUDGET_WAYS}`
    : `bắt đầu trước khi có ngân sách và vượt (đã chi ${formatCost(committedUsd(job, rates))}, tổng khoảng ${total} trên ${formatCost(budgetUsd)}), ${STARTED_OVER_BUDGET_WAY}`;
}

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
  if (budgetUsd !== undefined && waitsForBudgetChoice(job, budgetUsd, video.clipRatesNow())) {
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

export async function seriesPlaceOf(sessionId: string): Promise<SeriesPlaces> {
  const { ws, session } = await board.findSession(sessionId);
  return seriesPlaces(
    ws.series.find((s) => s.id === session.seriesId),
    ws.assets,
  );
}

export async function videoStarts(sessionId: string, numbers: number[]) {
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
    const rates = video.clipRatesNow();
    const usd = holdPriceUsd(job, rates);
    const ceilingUsd = withCeilingFromBudget(job, series?.budget?.usd, rates).ceilingUsd;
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

export const planOf = (starts: VideoStart[]) => ({
  usd: starts.reduce((n, s) => n + s.usd, 0),
  state: starts.map((s) => s.state).join("|"),
});

export const startLine = (s: VideoStart) =>
  `- #${s.number} "${s.script.title}": ${s.step}, khoảng ${formatCost(s.usd)}${s.unknownPrice ? " (có bước chưa biết giá)" : ""}${s.ceilingUsd === undefined ? "" : `; trần ngân sách ${formatCost(s.ceilingUsd)}`}`;

export const PAUSE_HINT =
  "dừng sau các cảnh chính và giọng để người dùng duyệt: xem khung hình bằng view_scene_picture, rồi gọi make_videos lần nữa để quay tiếp.";

export function videoStateLine(
  job: VideoJob,
  script: Script,
  staging: Staging,
  places: SeriesPlaces,
  budgetUsd?: number,
): string {
  const waiting = job.status === "done" ? null : atCeilingText(job);
  if (waiting) return waiting;
  const rates = video.clipRatesNow();
  const holdUsd = () => formatCost(holdPriceUsd(job, rates));
  if (budgetUsd !== undefined && waitsForBudgetChoice(job, budgetUsd, rates)) {
    return fitsByStagingAgain(job)
      ? `đã dàn dựng, ${overBudgetText(job, budgetUsd)}`
      : overBudgetText(job, budgetUsd);
  }
  switch (job.status) {
    case "idle":
      return readyToMake(job, script, places)
        ? stopsForPreview(job)
          ? `đã dàn dựng, chưa tạo; tạo các cảnh chính khoảng ${holdUsd()}, cả video khoảng ${formatCost(costToFinishUsd(job, rates) ?? 0)}`
          : `đã dàn dựng, chưa tạo; tạo khoảng ${holdUsd()}`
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
      return `dừng chờ duyệt các cảnh chính và giọng; quay tiếp khoảng ${holdUsd()}`;
    case "stopped":
      return `đã dừng; tạo tiếp khoảng ${holdUsd()}`;
    case "failed":
      return failedUnpaid(job)
        ? "dàn dựng bị lỗi (stage_scripts)"
        : refusedLines(job).length
          ? `${refusedLines(job).map(refusedLineRefusal).join(" ")} (đổi lời bằng draft_line_words hoặc change_words)`
          : `lỗi giữa chừng${job.error ? `: ${outsideError(job.error)}` : ""}; tạo tiếp khoảng ${holdUsd()}`;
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

export async function scriptsForOrder(sessionId: string, numbers: number[] | undefined) {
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

export const orderPlanOf = (plan: OrderPlan) => ({
  usd: plan.price.maxUsd,
  state: [
    ...plan.price.lines.map((l) => `${l.scriptId}:${l.staged}:${l.usd.toFixed(4)}`),
    plan.price.maxUsd.toFixed(4),
  ].join("|"),
});

export function orderLines(plan: OrderPlan, number: (id: string) => number): string[] {
  return plan.price.lines.map((line) => {
    const script = plan.toMake.find((s) => s.id === line.scriptId);
    return `- #${number(line.scriptId)} "${script?.title ?? ""}": ${line.staged ? "đã dàn dựng" : "chưa dàn dựng, sẽ dàn dựng trước"}, khoảng ${formatCost(line.usd)}`;
  });
}

export function openOrderLine(order: VideoOrder): string {
  const left = order.leftOut.length
    ? ` Bỏ ra ${order.leftOut.length}: ${[...new Set(order.leftOut.map((l) => LEFT_OUT_TEXT[l.why]))].join("; ")}.`
    : "";
  return `Lượt tạo video đang chạy: ${unsettledIds(order).length} đang dàn dựng hoặc chờ, ${order.started.length} đã bắt đầu, tối đa ${formatCost(order.maxUsd)}.${left} Dừng cả lượt bằng stop_video không có number.`;
}
