import { spentUsd } from "../../../shared/cost/charges";
import { placePictureToMake, placePictureUsd } from "../../../shared/cost/place-picture-cost";
import { moneyText, paidSoFar } from "../../../shared/cost/table";
import { formatCost } from "../../../shared/credits";
import { directionAt } from "../../../shared/direction";
import type { Asset } from "../../../shared/ipc";
import { waitingDrafts } from "../../../shared/line-words";
import { refusedLines } from "../../../shared/refused-words";
import { stagedWithoutPlace } from "../../../shared/series-place";
import {
  OUTDATED_TEXT,
  type OutdatedReason,
  type StagingStatus,
} from "../../../shared/staging-status";
import { frameProducts, isGenerated, type VideoJob } from "../../../shared/video-job";

export const STATUS: Record<VideoJob["status"], string> = {
  idle: "chưa bắt đầu",
  waiting: "đang chờ tới lượt (chưa sửa được)",
  running: "đang tạo (chưa sửa được)",
  stopped: "đã dừng giữa chừng (người dùng bấm tạo tiếp trước khi sửa)",
  failed: "bị lỗi giữa chừng (người dùng bấm tạo tiếp trước khi sửa)",
  review:
    "đang chờ người dùng nghe và xem các cảnh chính trước khi quay (sửa khung hình lúc này rất rẻ)",
  done: "xong",
};

export interface Staging {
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

export function describeVideo(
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

export function describePlan(job: VideoJob | null, staging: Staging): string {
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
