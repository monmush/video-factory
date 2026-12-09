import { frameUsd, inFlightUsd, shotEstimateUsd, soundAskUsd } from "./cost/estimate";
import { VOICE_SAMPLE_USD } from "./cost/rates";
import { swapEstimateUsd } from "./cost/swap-cost";
import { formatCost } from "./credits";
import { segmentEstimateUsd } from "./model-requests";
import { soundInFlight } from "./sound";
import { actionKey, type JobStep, requestWithdrawn, stopJob, type VideoJob } from "./video-job";
import { voiceInFlight } from "./voice-step";
import { swapping } from "./voice-swap";

export interface PaidWork {
  videos: number;
  requests: number;
  usd: number;
}

export interface SentRequest {
  step: JobStep;
  requestId: string;
  usd: number | null;
}

export const makingVideo = (job: Pick<VideoJob, "status">) =>
  job.status === "running" || job.status === "waiting";

const awaitedRequest = (s: { requestId?: string; resultUrl?: string }) =>
  s.resultUrl ? undefined : s.requestId;

function sent<T extends { requestId?: string; resultUrl?: string }>(
  items: readonly T[],
  step: (item: T) => JobStep,
  usd: (item: T) => number | null,
): SentRequest[] {
  return items.flatMap((item) => {
    const requestId = awaitedRequest(item);
    return requestId ? [{ step: step(item), requestId, usd: usd(item) }] : [];
  });
}

export const sentRequests = (job: VideoJob): SentRequest[] => [
  ...sent(
    job.frames.filter((f) => !f.file && !f.error),
    (f) => ({ frame: f.id }),
    (f) => frameUsd(job, f),
  ),
  ...sent(
    job.shots.filter((s) => s.state === "rendering"),
    (s) => ({ shot: s.index }),
    (s) => shotEstimateUsd(job, s),
  ),
  ...sent(
    (job.segments ?? []).filter((s) => s.state === "rendering"),
    (s) => ({ segment: s.id }),
    (s) => segmentEstimateUsd(job, s),
  ),
  ...sent(
    (job.segments ?? [])
      .filter(swapping)
      .filter((s) => s.swap.state === "rendering")
      .map((segment) => ({ segment, ...segment.swap })),
    ({ segment }) => ({ swap: segment.id }),
    ({ segment }) => swapEstimateUsd(job, segment),
  ),
  ...sent(
    (job.sounds ?? []).filter(soundInFlight),
    (s) => ({ sound: s.id }),
    (s) => soundAskUsd(job, s),
  ),
  ...sent(
    (job.voices ?? []).filter(voiceInFlight),
    (v) => ({ voice: v.characterId }),
    () => VOICE_SAMPLE_USD,
  ),
];

export const stepKey = (step: JobStep) =>
  actionKey(
    "frame" in step
      ? { kind: "poll-frame", frame: step.frame }
      : "shot" in step
        ? { kind: "poll-shot", index: step.shot }
        : "segment" in step
          ? { kind: "poll-segment", segment: step.segment }
          : "swap" in step
            ? { kind: "poll-swap", segment: step.swap }
            : "voice" in step
              ? { kind: "poll-voice", voice: step.voice }
              : { kind: "poll-sound", sound: step.sound },
  );

const beingSent = <T extends { sending?: string }>(
  items: readonly T[],
  step: (item: T) => JobStep,
) => items.filter((item) => item.sending).map(step);

export function stepsOut(job: VideoJob): JobStep[] {
  const steps = [
    ...sentRequests(job).map((r) => r.step),
    ...beingSent(job.frames, (f) => ({ frame: f.id })),
    ...beingSent(job.shots, (s) => ({ shot: s.index })),
    ...beingSent(job.segments ?? [], (s) => ({ segment: s.id })),
    ...(job.segments ?? []).filter((s) => s.swap?.sending).map((s) => ({ swap: s.id })),
    ...beingSent(job.sounds ?? [], (s) => ({ sound: s.id })),
    ...beingSent(job.voices ?? [], (v) => ({ voice: v.characterId })),
  ];
  return [...new Map(steps.map((step) => [stepKey(step), step])).values()];
}

const notBeingSent = <T extends { sending?: string }>(item: T): T =>
  item.sending ? { ...item, sending: undefined } : item;

export function stoppedWithNothingInFlight(job: VideoJob, now: string): VideoJob {
  const stopped = stopJob(job, now);
  const withdrawn = sentRequests(stopped).reduce(
    (current, request) => requestWithdrawn(current, request.step, request.requestId),
    stopped,
  );
  return {
    ...withdrawn,
    frames: withdrawn.frames.map(notBeingSent),
    shots: withdrawn.shots.map(notBeingSent),
    ...(withdrawn.segments ? { segments: withdrawn.segments.map(notBeingSent) } : {}),
    ...(withdrawn.sounds ? { sounds: withdrawn.sounds.map(notBeingSent) } : {}),
    ...(withdrawn.voices ? { voices: withdrawn.voices.map(notBeingSent) } : {}),
  };
}

export const sentRequestOf = (job: VideoJob, step: JobStep) =>
  sentRequests(job).find((r) => stepKey(r.step) === stepKey(step)) ?? null;

export function paidWork(jobs: readonly VideoJob[]): PaidWork {
  return jobs.reduce(
    (work, job) => ({
      videos: work.videos + (makingVideo(job) ? 1 : 0),
      requests: work.requests + sentRequests(job).length,
      usd: work.usd + inFlightUsd(job),
    }),
    { videos: 0, requests: 0, usd: 0 },
  );
}

const recutting = (job: Pick<VideoJob, "status" | "recut">) =>
  job.status === "done" && Boolean(job.recut);

export const keepsRunnerBusy = (job: VideoJob) =>
  makingVideo(job) || sentRequests(job).length > 0 || recutting(job);

export function videosBeingMade(jobs: readonly VideoJob[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const job of jobs.filter(makingVideo)) {
    counts[job.sessionId] = (counts[job.sessionId] ?? 0) + 1;
  }
  return counts;
}

export interface Confirmation {
  message: string;
  detail: string;
}

const owed = (usd: number) => `~${formatCost(usd)}`;

const stopsAndResumesFree = (steps: number) =>
  `${steps} bước đang tạo sẽ dừng khi bạn tắt app. Mở lại rồi bấm tạo lại như cũ để nhận kết quả, không mất thêm chi phí.`;

export function quitConfirmation(work: PaidWork, blockingCalls: number): Confirmation | null {
  if (!work.videos && !work.requests && !blockingCalls) return null;
  const sentences = [
    work.requests
      ? `${work.requests} yêu cầu đã gửi vẫn chạy và vẫn tính tiền (${owed(work.usd)}).`
      : null,
    work.videos || work.requests
      ? "Mở lại ứng dụng để nhận kết quả và tạo tiếp phần còn lại."
      : null,
    blockingCalls ? stopsAndResumesFree(blockingCalls) : null,
  ];
  return {
    message: work.videos ? `Đang tạo ${work.videos} video` : "Đang tạo dở",
    detail: sentences.filter(Boolean).join(" "),
  };
}

export function windowCloseConfirmation(blockingCalls: number): Confirmation | null {
  if (!blockingCalls) return null;
  return {
    message: "Đang tạo dở",
    detail: stopsAndResumesFree(blockingCalls),
  };
}

export const stillOwedHint = (usd: number) =>
  usd > 0 ? `· vẫn trả tối đa ${owed(usd)}` : undefined;

export function deleteWarning(work: PaidWork): string | null {
  if (!work.videos && !work.requests) return null;
  const making = `Đang tạo ${work.videos} video`;
  if (!work.requests) return `${making}, sẽ dừng lại.`;
  const lost = `${work.requests} yêu cầu đã gửi vẫn tính tiền (${owed(work.usd)}), kết quả sẽ mất.`;
  return work.videos ? `${making}. ${lost}` : lost;
}
