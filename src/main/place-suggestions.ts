import { resolveChoice, type VoiceSuggestion } from "../shared/ipc";
import { cleanPlaceText } from "../shared/place-prompt";
import { readSettings } from "./settings";
import { askText, parseJsonObject, textAiIsOwn, textAiMode } from "./text-ai";

const SUGGEST_TIMEOUT_MS = 60_000;
const FIXTURE_PAUSE_MS = 1200;
const SUGGESTIONS = 3;
const LABEL_WORDS = 4;
const TEXT_CHARS = 200;

const SYSTEM = `Bạn gợi ý bối cảnh quay cho video ngắn dọc tiếng Việt. Một máy tạo ảnh sẽ đọc mô tả của bạn để tạo ảnh chụp thật của nơi đó, nên mô tả phải cụ thể và nhìn thấy được.

Trả về đúng ${SUGGESTIONS} gợi ý khác hẳn nhau và đều hợp với tên và mô tả bối cảnh. Mỗi gợi ý có:
- "label": tối đa ${LABEL_WORDS} chữ, ví dụ "Góc bếp buổi sáng".
- "text": một đến hai câu tiếng Việt, tối đa ${TEXT_CHARS} ký tự, tả một nơi có thật và đáng tin: loại không gian, ánh sáng, vật liệu, đồ vật chính.

Nơi đó không có người, không có bao bì sản phẩm, không có chữ, biển hiệu hay logo. Không nhắc tên thương hiệu.

Chỉ trả về một đối tượng JSON hợp lệ, không markdown, đúng dạng:
{"suggestions":[{"label":"","text":""}]}`;

const FIXTURE_SUGGESTIONS: readonly VoiceSuggestion[] = [
  {
    label: "Phòng khách sáng",
    text: "Phòng khách nhỏ, ánh nắng buổi sáng qua cửa sổ lớn, sàn gỗ sáng màu, ghế sofa vải be và một chậu cây xanh.",
  },
  {
    label: "Góc bếp ấm",
    text: "Góc bếp gia đình gọn gàng, mặt bàn đá trắng, tủ gỗ, đèn vàng ấm buổi tối, vài chiếc bát đĩa xếp trên kệ.",
  },
  {
    label: "Quán cà phê",
    text: "Quán cà phê yên tĩnh, tường gạch thô, bàn gỗ tròn, ánh sáng tự nhiên dịu từ cửa kính, cây xanh treo trên trần.",
  },
];

const prompt = (name: string, description: string) =>
  `Bối cảnh: ${name.trim() || "(chưa đặt tên)"}\nMô tả: ${description.trim()}`;

const words = (text: string, most: number) =>
  text.split(/\s+/).filter(Boolean).slice(0, most).join(" ");

function cleanSuggestions(raw: unknown): VoiceSuggestion[] {
  const list = (raw as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: VoiceSuggestion[] = [];
  for (const item of list) {
    const label = words(String((item as { label?: unknown })?.label ?? "").trim(), LABEL_WORDS);
    const text = [...cleanPlaceText((item as { text?: unknown })?.text)]
      .slice(0, TEXT_CHARS)
      .join("");
    if (!label || !text || seen.has(text)) continue;
    seen.add(text);
    out.push({ label, text });
  }
  return out.slice(0, SUGGESTIONS);
}

export async function suggestPlaces(input: {
  name: string;
  description: string;
}): Promise<VoiceSuggestion[]> {
  if (!(input.name.trim() || input.description.trim()) || !textAiIsOwn()) return [];
  if (textAiMode() === "fixture") {
    await new Promise((resolve) => setTimeout(resolve, FIXTURE_PAUSE_MS));
    return [...FIXTURE_SUGGESTIONS];
  }
  const settings = readSettings();
  const choice = resolveChoice({ model: settings.chatModel, effort: settings.chatEffort });
  const answer = await askText({
    system: SYSTEM,
    prompt: prompt(input.name, input.description),
    purpose: "suggest-place-picture",
    model: choice.model,
    effort: choice.effort,
    timeoutMs: SUGGEST_TIMEOUT_MS,
  });
  return cleanSuggestions(parseJsonObject<unknown>(answer));
}
