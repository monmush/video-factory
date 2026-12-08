export type FormatKind =
  | "dialogue"
  | "presenter"
  | "narrated"
  | "product"
  | "host"
  | "episodes"
  | "faceless"
  | "animation";

interface FormatBase {
  kind: FormatKind;
  title: string;
  description: string;
}

export interface AvailableFormat extends FormatBase {
  status: "available";
  recipe: string;
  cast: { min: number; max: number };
  castHint: string;
  placeholder: string;
}

export interface ComingFormat extends FormatBase {
  status: "coming";
}

export type Format = AvailableFormat | ComingFormat;

export const FORMATS: readonly Format[] = [
  {
    kind: "dialogue",
    status: "available",
    title: "Tiểu phẩm đối thoại",
    description: "Hai hoặc ba nhân vật trò chuyện trong một tình huống ngắn.",
    recipe:
      "Thể loại: tiểu phẩm đối thoại. Hai hoặc ba nhân vật trò chuyện với nhau trong một tình huống đời thường. Mỗi video là một tình huống trọn vẹn, mở đầu gây tò mò và kết bằng một câu chốt.",
    cast: { min: 2, max: 3 },
    castHint: "Tiểu phẩm cần 2 hoặc 3 nhân vật.",
    placeholder:
      "Tiểu phẩm nói về điều gì: ai trò chuyện với ai, ở đâu, giọng điệu, cách nhắc đến sản phẩm…",
  },
  {
    kind: "presenter",
    status: "available",
    title: "Một nhân vật trước ống kính",
    description: "Một nhân vật nói thẳng với người xem.",
    recipe:
      "Thể loại: một nhân vật trước ống kính. Chỉ một nhân vật, nhìn thẳng vào máy quay và nói với người xem như đang trò chuyện. Không có người thứ hai lên tiếng.",
    cast: { min: 1, max: 1 },
    castHint: "Thể loại này cần đúng 1 nhân vật.",
    placeholder: "Nhân vật nói về điều gì: chủ đề, giọng điệu, cách nhắc đến sản phẩm…",
  },
  {
    kind: "narrated",
    status: "coming",
    title: "Kể chuyện có giọng đọc",
    description: "Giọng đọc dẫn chuyện trên các cảnh minh họa.",
  },
  {
    kind: "product",
    status: "coming",
    title: "Quảng cáo sản phẩm có lời bình",
    description: "Cận cảnh sản phẩm thật, có giọng đọc giới thiệu.",
  },
  {
    kind: "host",
    status: "coming",
    title: "Video có người dẫn AI",
    description: "Một người dẫn ảo giới thiệu sản phẩm qua nhiều video.",
  },
  {
    kind: "episodes",
    status: "coming",
    title: "Phim ngắn nhiều tập",
    description: "Câu chuyện nối tiếp qua từng tập, cùng dàn nhân vật.",
  },
  {
    kind: "faceless",
    status: "coming",
    title: "Video không lộ mặt",
    description: "Chia sẻ kiến thức, mẹo vặt mà không cần lên hình.",
  },
  {
    kind: "animation",
    status: "coming",
    title: "Hoạt hình",
    description: "Phong cách 3D, anime hoặc đất sét cho cùng kịch bản.",
  },
];

export const AVAILABLE_FORMATS = FORMATS.filter(
  (format): format is AvailableFormat => format.status === "available",
);

export function availableFormat(kind: FormatKind | null | undefined): AvailableFormat | null {
  return AVAILABLE_FORMATS.find((format) => format.kind === kind) ?? null;
}

export function guidanceWithFormat(kind: FormatKind | null | undefined, text: string): string {
  const format = availableFormat(kind);
  if (!format) return text;
  const trimmed = text.trim();
  if (trimmed.startsWith(format.recipe)) return text;
  return trimmed ? `${format.recipe}\n\n${trimmed}` : format.recipe;
}

export function castNote(
  kind: FormatKind | null | undefined,
  characterCount: number,
): string | null {
  const format = availableFormat(kind);
  if (!format) return null;
  const { min, max } = format.cast;
  return characterCount >= min && characterCount <= max ? null : format.castHint;
}
