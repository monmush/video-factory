import { resolveChoice } from "../../shared/ipc";
import { cleanWords } from "../../shared/line-words";
import type { VideoJob } from "../../shared/video-job";
import { readSettings } from "../settings";
import { askText, parseJsonObject, textAiIsOwn, textAiMode } from "../text-ai";
import { fixtureRefusedWords } from "./fixture-net";

const REWORD_TIMEOUT_MS = 60_000;
const FIXTURE_PAUSE_MS = 800;

const syllables = (text: string) => cleanWords(text).split(" ").filter(Boolean).length;

const SYSTEM = `Bạn sửa một câu thoại tiếng Việt của video ngắn. Máy tạo giọng đã từ chối câu này vì nội dung.

Viết lại đúng câu đó:
- Giữ nghĩa, ý đùa và giọng điệu của người nói.
- Gần bằng số âm tiết của câu cũ (lệch tối đa 2).
- Không chê bai, xúc phạm hay nói nặng lời về ngoại hình hay con người ai; nói nhẹ nhàng hơn mà vẫn tự nhiên.
- Chỉ một câu, không thêm lời dẫn.

Chỉ trả về một đối tượng JSON hợp lệ, không markdown: {"text":""}`;

function prompt(job: VideoJob, line: number): string {
  const at = job.lines[line];
  const near = (i: number) => {
    const l = job.lines[i];
    return l ? `${l.speaker}: ${l.text}` : null;
  };
  return [
    near(line - 1) && `Câu trước: ${near(line - 1)}`,
    `Câu cần sửa (${syllables(at?.text ?? "")} âm tiết) — ${at?.speaker ?? ""}: ${at?.text ?? ""}`,
    near(line + 1) && `Câu sau: ${near(line + 1)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function fixtureRewording(text: string): string {
  const refused = fixtureRefusedWords();
  const softened = refused.reduce((words, word) => words.split(word).join(""), text);
  const cleaned = cleanWords(softened);
  return cleaned && cleaned !== cleanWords(text)
    ? cleaned
    : `${cleanWords(text).replace(/[.!?…]+$/u, "")} nhé!`;
}

export async function rewordRefusedLine(job: VideoJob, line: number): Promise<string | null> {
  const current = job.lines[line]?.text ?? "";
  if (!current.trim() || !textAiIsOwn()) return null;
  if (textAiMode() === "fixture") {
    await new Promise((resolve) => setTimeout(resolve, FIXTURE_PAUSE_MS));
    return fixtureRewording(current);
  }
  const settings = readSettings();
  const choice = resolveChoice({ model: settings.chatModel, effort: settings.chatEffort });
  const answer = await askText({
    system: SYSTEM,
    prompt: prompt(job, line),
    purpose: "reword-refused-line",
    sessionId: job.sessionId,
    model: choice.model,
    effort: choice.effort,
    timeoutMs: REWORD_TIMEOUT_MS,
  });
  const text = cleanWords(String(parseJsonObject<{ text?: unknown }>(answer).text ?? ""));
  return text && text !== cleanWords(current) ? text : null;
}
