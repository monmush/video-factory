import type { Mishap, MishapKind } from "./mishaps";
import { type ModelKind, modelName } from "./models";
import { frameFor, type JobShot, segmentAnchor, type VideoJob } from "./video-job";
import { isVoiceModelId, voiceModel } from "./voice-models";
import { SWAP_MODEL } from "./voice-swap";

type Made = "still" | "clip";
type Outcome = "made" | "making" | "failed";

const REDRAWN_KINDS: readonly MishapKind[] = [
  "lettering",
  "packaging",
  "people",
  "gaze",
  "product",
];
const NOTHING_REDONE_KINDS: readonly MishapKind[] = [
  "still-instead",
  "simpler",
  "cut-kept",
  "lips-kept",
  "held",
];

const MODEL_KIND: Record<Made, ModelKind> = { still: "image", clip: "motion" };

function nameOf(made: Made, model: string): string {
  if (model === SWAP_MODEL.id) return SWAP_MODEL.name;
  return isVoiceModelId(model) ? voiceModel(model).name : modelName(MODEL_KIND[made], model);
}

function who(made: Made, model: string | undefined): string {
  const name = model ? nameOf(made, model) : undefined;
  return name && name !== model ? name : "mô hình";
}

function cause(kind: MishapKind, made: Made, model: string | undefined): string {
  const by = who(made, model);
  const thing = made === "still" ? "hình" : "cảnh";
  switch (kind) {
    case "lettering":
      return `${by} tự thêm chữ vào ${thing}`;
    case "packaging":
      return `${by} tự vẽ thêm bao bì vào hình`;
    case "people":
      return "Hình vẽ sai số người";
    case "gaze":
      return "Nhân vật trong hình nhìn sai hướng";
    case "cut":
      return "Lời nói bị cắt ở cuối";
    case "cut-kept":
      return "Lời nói có thể bị cắt ở cuối, hãy nghe lại cảnh này";
    case "lips":
      return "Giọng mới lệch khẩu hình";
    case "lips-kept":
      return "Giọng có thể lệch khẩu hình, hãy xem lại cảnh này";
    case "silent":
      return `${by} không nói lời thoại`;
    case "too-long":
      return `Câu thoại dài hơn mức ${by} nói được`;
    case "long-prompt":
      return `Mô tả cảnh dài hơn mức ${by} nhận được`;
    case "voice-short":
      return `Mẫu giọng ngắn hơn mức ${by} nhận được`;
    case "refused":
      return `${by} từ chối tạo ${thing} này`;
    case "error":
      return `${by} báo lỗi`;
    case "timeout":
      return `${by} không trả kết quả kịp`;
    case "app":
      return `Ứng dụng gặp lỗi khi ${made === "still" ? "vẽ hình" : "tạo cảnh"}`;
    case "still-instead":
      return "Không tạo được chuyển động, dùng ảnh tĩnh";
    case "simpler":
      return "Không vẽ được hình như dàn dựng, dùng cách vẽ đơn giản hơn";
    case "held":
      return "Lời mới dài hơn cảnh này nên cảnh dừng hình ở cuối, hãy xem lại cảnh này";
    case "account":
      return "Tài khoản bị từ chối";
    case "product":
      return "Sản phẩm trong hình bị thiếu hoặc khác ảnh sản phẩm";
  }
}

const KEPT_WITH_ITS_FLAG = ", hãy xem lại hình này";

function consequence(
  { kind, kept }: Pick<Group, "kind" | "kept">,
  made: Made,
  outcome: Exclude<Outcome, "failed">,
): string {
  if (kept) return KEPT_WITH_ITS_FLAG;
  if (NOTHING_REDONE_KINDS.includes(kind)) return "";
  const tense = outcome === "made" ? "đã" : "đang";
  if (kind === "cut") return ` nên ${tense} tạo lại dài hơn`;
  if (kind === "lips") return ` nên ${tense} thay giọng lại`;
  if (REDRAWN_KINDS.includes(kind)) return ` nên ${tense} ${made === "still" ? "vẽ" : "tạo"} lại`;
  return `, ${tense} thử lại`;
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface Group {
  kind: MishapKind;
  model?: string;
  kept?: true;
  count: number;
}

function grouped(mishaps: readonly Mishap[]): Group[] {
  const groups: Group[] = [];
  for (const m of mishaps) {
    const same = groups.find((g) => g.kind === m.kind && g.model === m.model && g.kept === m.kept);
    if (same) same.count += 1;
    else groups.push({ kind: m.kind, model: m.model, kept: m.kept, count: 1 });
  }
  return groups;
}

function itemNotes(mishaps: readonly Mishap[] | undefined, made: Made, outcome: Outcome) {
  const groups = grouped(mishaps ?? []);
  return groups.map((g, i) => {
    const last = i === groups.length - 1;
    const after =
      outcome === "failed" && last
        ? ""
        : consequence(g, made, outcome === "failed" ? "made" : outcome);
    const times = g.count > 1 ? ` ${g.count} lần` : "";
    return `${capitalized(cause(g.kind, made, g.model))}${times}${after}.`;
  });
}

const STILL_FAILED = "Chưa vẽ được hình này.";
const SCENE_FAILED = "Chưa tạo được cảnh này, giữ Thử lại để tạo lại.";
const SPEECH_OF_ANOTHER_SCENE_FAILED = "Chưa tạo được lời nói của cảnh này.";

const outcomeOf = (state: string): Outcome =>
  state === "done" ? "made" : state === "failed" ? "failed" : "making";

export function sceneNotes(job: VideoJob, shot: JobShot): string[] {
  const frame = frameFor(job, shot);
  const segment = job.segments?.find((s) => s.shots.includes(shot.index));
  const frameOutcome: Outcome = frame?.file ? "made" : frame?.error ? "failed" : "making";
  const segmentOutcome = segment ? outcomeOf(segment.state) : "making";
  const shotOutcome = outcomeOf(shot.state);
  const notes = [
    ...itemNotes(frame?.mishaps, "still", frameOutcome),
    ...itemNotes(segment?.mishaps, "clip", segmentOutcome),
    ...itemNotes(shot.mishaps, "clip", shotOutcome),
  ];
  const failed = [
    ...(frameOutcome === "failed" ? [STILL_FAILED] : []),
    ...(shotOutcome === "failed" ||
    (segment && segmentOutcome === "failed" && segmentAnchor(segment) === shot.index)
      ? [SCENE_FAILED]
      : segmentOutcome === "failed"
        ? [SPEECH_OF_ANOTHER_SCENE_FAILED]
        : []),
  ];
  return [...notes, ...failed];
}
