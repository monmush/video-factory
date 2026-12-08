import {
  STARTER_BAN_BEP,
  STARTER_CO_HANH,
  STARTER_KHOA,
  STARTER_LINH,
  STARTER_PHONG_KHACH,
  STARTER_QUAN_CA_PHE,
} from "./starters";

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
  starterPlace: string;
  castHint: string;
  placeholder: string;
  targetSec: number;
  direction: string;
  writing: readonly string[];
  noCastHint: string;
  staging: readonly string[];
  speakerUnseen: boolean;
  sample: string;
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
    starterPlace: STARTER_QUAN_CA_PHE,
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
    speakerUnseen: false,
    sample:
      "Hai người bạn thân trò chuyện ở quán cà phê. Mỗi video một tình huống đời thường: một người hiểu sai, người kia giải thích, kết bằng một câu gây cười. Giọng vui, gần gũi.",
  },
  {
    kind: "presenter",
    status: "available",
    title: "Một nhân vật trước ống kính",
    description: "Một nhân vật nói thẳng với người xem.",
    cast: { min: 1, max: 1 },
    starterCast: [STARTER_LINH],
    starterPlace: STARTER_PHONG_KHACH,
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
    speakerUnseen: false,
    sample:
      "Một cô gái trẻ chia sẻ mẹo chăm sóc da mỗi ngày, nói thẳng với người xem. Mỗi video một mẹo, giọng thân thiện, kết bằng một lời rủ thử.",
  },
  {
    kind: "narrated",
    status: "available",
    title: "Kể chuyện có giọng đọc",
    description: "Giọng đọc dẫn chuyện trên các cảnh minh họa.",
    cast: { min: 1, max: 1 },
    starterCast: [STARTER_CO_HANH],
    starterPlace: STARTER_QUAN_CA_PHE,
    castHint: "Thể loại này cần đúng 1 người kể.",
    placeholder:
      "Câu chuyện kể về điều gì: người kể là ai, chuyện ở đâu, giọng kể, cách nhắc đến sản phẩm…",
    targetSec: 45,
    direction:
      "Kể chuyện có giọng đọc: một người kể một câu chuyện ngắn. Người kể chỉ có giọng, không lên hình. Các cảnh minh họa câu chuyện bằng bối cảnh, đồ vật và đôi tay, không lộ mặt ai.",
    writing: [
      "Thể loại là kể chuyện có giọng đọc: mọi lượt thoại đều của người kể, nhân vật duy nhất trong danh sách. Người kể chỉ có giọng, không lên hình.",
      'Kể ở ngôi thứ ba hoặc xưng "tôi", như kể lại một chuyện. Không phải cuộc trò chuyện, không có câu nói qua lại giữa các nhân vật.',
      "Câu chuyện có một hình ảnh mở đầu, một chỗ rẽ nhỏ ở giữa và một câu kết đáng nhớ.",
      "Câu ngắn, dễ đọc thành tiếng. Mỗi lượt thoại là một khoảnh khắc vẽ được thành hình.",
    ],
    noCastHint:
      "(Chưa chọn nhân vật. Không tạo nhiều người nói; viết mọi lượt thoại cho một người kể.)",
    staging: [
      "Format: one narrator tells a short story. The narrator is only heard, never on screen, and no person with a readable face appears in any shot.",
      "Shots are `wide` (the place, set for the story) and `detail` (objects, hands, an action). Alternate them; never the same kind three times in a row. The pictures of each line show what that line talks about.",
      "Lean on atmosphere, objects and the place that carry each beat of the story: the light, a texture, a thing left on a table, a door half open.",
    ],
    speakerUnseen: true,
    sample:
      "Giọng kể ấm, chậm rãi, kể những câu chuyện ngắn về một tiệm bánh nhỏ: mẻ bánh đầu ngày, vị khách quen, mùi bơ buổi sớm. Mỗi video một câu chuyện, kết bằng một câu đáng nhớ.",
  },
  {
    kind: "faceless",
    status: "available",
    title: "Video không lộ mặt",
    description: "Chia sẻ kiến thức, mẹo vặt mà không cần lên hình.",
    cast: { min: 1, max: 1 },
    starterCast: [STARTER_LINH],
    starterPlace: STARTER_BAN_BEP,
    castHint: "Thể loại này cần đúng 1 giọng nói.",
    placeholder: "Video chỉ cách làm gì: làm bằng gì, ở đâu, giọng nói, cách nhắc đến sản phẩm…",
    targetSec: 30,
    direction:
      "Video không lộ mặt: chỉ thấy đôi tay, đồ vật và bối cảnh. Một giọng nói giải thích cho người xem. Không bao giờ lộ mặt ai.",
    writing: [
      "Thể loại là video không lộ mặt: mọi lượt thoại đều của một giọng nói, nhân vật duy nhất trong danh sách. Người nói chỉ có giọng, không lên hình.",
      'Nói thẳng với người xem, gọi người xem là "bạn". Mỗi lượt thoại là một bước hoặc một điều cần biết, chỉ ra được bằng đôi tay hoặc đồ vật.',
      "Câu đầu nói người xem sẽ nhận được gì; câu cuối là kết quả hoặc một lời mời ngắn.",
      "Không có câu nào cần thấy mặt người hay phản ứng của ai.",
    ],
    noCastHint:
      "(Chưa chọn nhân vật. Không tạo nhiều người nói; viết mọi lượt thoại cho một người kể.)",
    staging: [
      "Format: hands, objects and the place; one voice explains. The voice is never on screen, and no person with a readable face appears in any shot. Hands and forearms are welcome.",
      "Shots are `wide` (the place, set for the task) and `detail` (objects, hands, an action). Alternate them; never the same kind three times in a row. The pictures of each line show what that line talks about.",
      "Lean on hands doing the thing step by step on a surface: each step the voice names is shown at its words, close enough to follow.",
    ],
    speakerUnseen: true,
    sample:
      "Video hướng dẫn pha cà phê tại nhà, chỉ thấy đôi tay và dụng cụ trên bàn bếp. Mỗi video một cách pha, lời hướng dẫn ngắn gọn, rõ từng bước.",
  },
] as const satisfies readonly AvailableFormatData[];

export type AvailableFormatKind = (typeof AVAILABLE)[number]["kind"];

export type AvailableFormat = AvailableFormatData & { kind: AvailableFormatKind };

export type Format = AvailableFormat | ComingFormat;

export const FORMATS: readonly Format[] = [
  ...AVAILABLE,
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
    kind: "animation",
    status: "coming",
    title: "Hoạt hình",
    description: "Phong cách 3D, anime hoặc đất sét cho cùng kịch bản.",
  },
];

export const AVAILABLE_FORMATS: readonly AvailableFormat[] = AVAILABLE;

export const AVAILABLE_FORMAT_KINDS: readonly AvailableFormatKind[] = AVAILABLE.map((f) => f.kind);

export function availableFormat(kind: FormatKind | null | undefined): AvailableFormat | null {
  return AVAILABLE_FORMATS.find((format) => format.kind === kind) ?? null;
}

export const isAvailableFormatKind = (value: unknown): value is AvailableFormatKind =>
  AVAILABLE_FORMATS.some((format) => format.kind === value);

export const isSpeakerUnseen = (kind: FormatKind | null | undefined): boolean =>
  availableFormat(kind)?.speakerUnseen ?? false;

export const pictureNeeded = (
  kind: "character" | "product",
  format: FormatKind | null | undefined,
): boolean => kind === "product" || !isSpeakerUnseen(format);

export function castNote(
  kind: FormatKind | null | undefined,
  characterCount: number,
): string | null {
  const format = availableFormat(kind);
  if (!format) return null;
  const { min, max } = format.cast;
  return characterCount >= min && characterCount <= max ? null : format.castHint;
}

export interface FilledByHand {
  cast: boolean;
  place: boolean;
  description: boolean;
}

export const NOTHING_BY_HAND: FilledByHand = { cast: false, place: false, description: false };

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export const byHandAfterPicking = (
  byHand: FilledByHand,
  before: { characterIds: readonly string[]; environmentIds: readonly string[] },
  after: { characterIds: readonly string[]; environmentIds: readonly string[] },
): FilledByHand => ({
  ...byHand,
  cast: byHand.cast || !sameIds(before.characterIds, after.characterIds),
  place: byHand.place || !sameIds(before.environmentIds, after.environmentIds),
});

export const guidanceForChosenFormat = (
  guidance: string,
  byHand: boolean,
  next: FormatKind | null,
): string => (byHand ? guidance : (availableFormat(next)?.sample ?? ""));

export const formatStarters = (
  kind: FormatKind | null,
): { characterIds: readonly string[]; environmentIds: readonly string[] } => {
  const format = availableFormat(kind);
  return {
    characterIds: format?.starterCast ?? [],
    environmentIds: format ? [format.starterPlace] : [],
  };
};

export const startersForChosenFormat = (
  selected: readonly string[],
  byHand: boolean,
  nextStarters: readonly string[],
): string[] => (byHand ? [...selected] : [...nextStarters]);

export function latestChoiceOnly(): { choose: () => () => boolean } {
  let latest = 0;
  return {
    choose: () => {
      const mine = ++latest;
      return () => mine === latest;
    },
  };
}
