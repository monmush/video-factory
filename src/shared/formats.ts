import { STARTER_KHOA, STARTER_LINH } from "./starters";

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

interface AvailableFormatData extends FormatBase {
  status: "available";
  cast: { min: number; max: number };
  starterCast: readonly string[];
  castHint: string;
  placeholder: string;
  targetSec: number;
  direction: string;
  writing: readonly string[];
  noCastHint: string;
  staging: readonly string[];
}

export interface ComingFormat extends FormatBase {
  status: "coming";
}

const AVAILABLE = [
  {
    kind: "dialogue",
    status: "available",
    title: "Tiểu phẩm đối thoại",
    description: "Hai hoặc ba nhân vật trò chuyện với nhau.",
    cast: { min: 2, max: 3 },
    starterCast: [STARTER_LINH, STARTER_KHOA],
    castHint: "Tiểu phẩm cần 2 hoặc 3 nhân vật.",
    placeholder:
      "Tiểu phẩm nói về điều gì: ai trò chuyện với ai, ở đâu, giọng điệu, cách nhắc đến sản phẩm…",
    targetSec: 45,
    direction:
      "Tiểu phẩm đối thoại: hai hoặc ba nhân vật trò chuyện với nhau trong một tình huống đời thường. Mỗi video là một tình huống trọn vẹn gồm ba bước: tình huống mở ra ngay câu đầu, một chỗ rẽ bất ngờ ở giữa, và một câu chốt ở cuối. Các nhân vật nói với nhau, không nói với người xem.",
    writing: [
      "Thể loại là tiểu phẩm đối thoại: mọi nhân vật trong danh sách (hai hoặc ba người) đều có lời thoại và đối đáp qua lại với nhau, không nói với người xem.",
      "Kịch bản đi theo ba bước: tình huống mở ra ngay câu đầu, một chỗ rẽ bất ngờ ở giữa, và câu chốt ở lượt thoại cuối.",
      "Mỗi lượt thoại phản ứng với lượt ngay trước nó. Không nhân vật nào nói quá hai lượt liền nhau.",
    ],
    noCastHint: "(Chưa chọn nhân vật. Dùng hai nhân vật hợp với định hướng.)",
    staging: [],
  },
  {
    kind: "presenter",
    status: "available",
    title: "Một nhân vật trước ống kính",
    description: "Một nhân vật nói thẳng với người xem.",
    cast: { min: 1, max: 1 },
    starterCast: [STARTER_LINH],
    castHint: "Thể loại này cần đúng 1 nhân vật.",
    placeholder: "Nhân vật nói về điều gì: chủ đề, giọng điệu, cách nhắc đến sản phẩm…",
    targetSec: 30,
    direction:
      "Một nhân vật trước ống kính: chỉ một nhân vật, nhìn thẳng vào máy quay và nói với người xem như đang trò chuyện với một người bạn. Mỗi video nói về một ý: câu đầu gây tò mò, phần giữa giải thích bằng một hoặc hai ví dụ cụ thể, câu cuối nói thẳng với người xem (một lời khuyên, một câu hỏi hoặc một lời mời). Không có người thứ hai lên tiếng.",
    writing: [
      "Thể loại là một nhân vật trước ống kính: cả kịch bản chỉ một nhân vật nói, nói thẳng với người xem. Không có người thứ hai, không có lời đáp.",
      'Nhân vật xưng hô với người xem theo định hướng; định hướng không nói thì xưng "mình" và gọi người xem là "bạn".',
      "Mỗi kịch bản nói về một ý duy nhất: câu đầu gây tò mò, phần giữa giải thích bằng một hoặc hai ví dụ cụ thể, câu cuối nói thẳng với người xem (một lời khuyên, một câu hỏi hoặc một lời mời).",
      "Chia lời nói thành nhiều lượt thoại ngắn của cùng nhân vật đó, mỗi lượt một ý nhỏ.",
    ],
    noCastHint: "(Chưa chọn nhân vật. Dùng đúng một nhân vật hợp với định hướng.)",
    staging: [
      "Format: one person talks to the viewer. In every shot where the character speaks, the character looks straight into the lens.",
      "There is no listener: never cut to a reaction or a listener shot. Vary the picture between lines with a different framing of the same person (medium, close) or a detail of what they talk about.",
    ],
  },
] as const satisfies readonly AvailableFormatData[];

export type AvailableFormatKind = (typeof AVAILABLE)[number]["kind"];

export type AvailableFormat = AvailableFormatData & { kind: AvailableFormatKind };

export type Format = AvailableFormat | ComingFormat;

export const FORMATS: readonly Format[] = [
  ...AVAILABLE,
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

export const AVAILABLE_FORMATS: readonly AvailableFormat[] = AVAILABLE;

export function availableFormat(kind: FormatKind | null | undefined): AvailableFormat | null {
  return AVAILABLE_FORMATS.find((format) => format.kind === kind) ?? null;
}

export const isAvailableFormatKind = (value: unknown): value is AvailableFormatKind =>
  AVAILABLE_FORMATS.some((format) => format.kind === value);

export function castNote(
  kind: FormatKind | null | undefined,
  characterCount: number,
): string | null {
  const format = availableFormat(kind);
  if (!format) return null;
  const { min, max } = format.cast;
  return characterCount >= min && characterCount <= max ? null : format.castHint;
}

const sameCast = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

export const castForChosenFormat = (
  selected: readonly string[],
  previous: FormatKind | null,
  starters: readonly string[],
): string[] => {
  const untouched =
    selected.length === 0 || sameCast(selected, availableFormat(previous)?.starterCast ?? []);
  return untouched ? [...starters] : [...selected];
};
