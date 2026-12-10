import { join } from "node:path";
import { nativeImage } from "electron";
import { z } from "zod";
import { formatCost } from "../../shared/credits";
import { cleanHandleInput, HANDLE_PATTERN, toHandle } from "../../shared/handle";
import {
  type AngleId,
  type Asset,
  type AssetInput,
  type CoreAngle,
  MAX_CHARACTER_IMAGES,
} from "../../shared/ipc";
import { groupNote } from "../../shared/model-groups";
import {
  currentPictureModelId,
  DEFAULT_PICTURE_MODEL,
  DEFAULT_PICTURE_SHAPE,
  PICTURE_MODEL_IDS,
  PICTURE_MODELS,
  PICTURE_SHAPES,
  type PictureModelId,
  type PictureShape,
  pictureModel,
  picturePriceUsd,
} from "../../shared/picture-models";
import {
  cleanPictureText,
  isChangeFor,
  MAX_PICTURE_PROMPT_CHARS,
  type PictureChange,
  type PictureKind,
  PLACE_CHANGES,
} from "../../shared/picture-prompt";
import type { StarterKind } from "../../shared/starters";
import {
  cleanSpoken,
  DEFAULT_VOICE_MODEL,
  MAX_SPOKEN_CHARS,
  VOICE_MODEL_IDS,
  VOICE_MODELS,
  type VoiceModelId,
  voiceModel,
  voiceSampleUsd,
} from "../../shared/voice-models";
import { nextVariant, voiceTakesOf } from "../../shared/voice-takes";
import { cleanVoiceText, guessVoiceTraits, MAX_VOICE_CHARS } from "../../shared/voices";
import { afterAssetSaved, followVoices } from "../asset-saved";
import { changeAsset, createAsset } from "../assets";
import { assetDir } from "../media";
import { makePicture } from "../picture-maker";
import { addStarters } from "../starters";
import { getWorkspace } from "../store";
import { makeTake } from "../voice-maker";
import { assetArg, defineOutside, KIND_NAME, libraryLine, type OutsideTool } from "./outside-tools";
import { assertPlanHolds } from "./quotes";

const ANGLES: readonly CoreAngle[] = ["closeup", "three-quarter", "full-body"];

const CHANGE_LABEL: Record<PictureChange, string> = {
  closeup: "cận mặt",
  "three-quarter": "góc 3/4",
  "full-body": "toàn thân",
  "other-angle": "góc khác",
  morning: "buổi sáng",
  sunset: "hoàng hôn",
  night: "ban đêm",
};

const PICTURE_KIND: Partial<Record<Asset["kind"], PictureKind>> = {
  character: "character",
  environment: "environment",
};

const NO_PRODUCT_PICTURES =
  "Sản phẩm chỉ dùng ảnh gốc từ máy người dùng: người dùng thêm ảnh sản phẩm trong Thư viện của M5 Studio.";

const ITEM_ARG = z.string().min(1).describe("id, @handle hoặc tên từ list_library");

const pictureModelsText = PICTURE_MODELS.map(
  (m) => `${m.id} (${[m.name, groupNote(m)].join(", ")})`,
).join("; ");
const voiceModelsText = VOICE_MODELS.map((m) => `${m.id} (${m.name})`).join(", ");

function inputOf(asset: Readonly<Asset>): AssetInput {
  return {
    kind: asset.kind,
    name: asset.name,
    handle: asset.handle,
    description: asset.description,
    images: asset.images.map((image) => ({
      source: "asset" as const,
      assetId: asset.id,
      id: image.id,
      ...(image.angle ? { angle: image.angle } : {}),
    })),
    ...(asset.contains ? { contains: asset.contains } : {}),
    ...(asset.voice !== undefined ? { voice: asset.voice } : {}),
  };
}

const itemLine = (asset: Pick<Asset, "name" | "handle" | "id">) =>
  `${asset.name} (@${asset.handle}, id ${asset.id})`;

const picturesInFlight = new Map<string, number>();
const sameOrdersInFlight = new Set<string>();

const SAME_PICTURE_RUNNING =
  "Đang tạo đúng ảnh này cho mục này. Chờ xong rồi xem bằng read_library_item; muốn thêm một ảnh nữa thì gọi lại không có quote để lấy giá mới.";

function holdPictureSlot(asset: Readonly<Asset>, plan: string): () => void {
  const busy = picturesInFlight.get(asset.id) ?? 0;
  if (asset.images.length + busy >= MAX_CHARACTER_IMAGES) throw new Error(fullText(asset));
  if (sameOrdersInFlight.has(plan)) throw new Error(SAME_PICTURE_RUNNING);
  picturesInFlight.set(asset.id, busy + 1);
  sameOrdersInFlight.add(plan);
  return () => {
    sameOrdersInFlight.delete(plan);
    const left = (picturesInFlight.get(asset.id) ?? 1) - 1;
    if (left > 0) picturesInFlight.set(asset.id, left);
    else picturesInFlight.delete(asset.id);
  };
}

const fullText = (asset: Pick<Asset, "name">) =>
  `${asset.name} đã đủ ${MAX_CHARACTER_IMAGES} ảnh. Không xóa ảnh từ ngoài được: người dùng bỏ bớt ảnh trong Thư viện của M5 Studio.`;

interface PictureArgs {
  item: string;
  model?: PictureModelId;
  shape?: PictureShape;
  reference?: number;
  change?: PictureChange;
}

function referenceSize(path: string) {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) throw new Error("Không đọc được ảnh mẫu");
  return image.getSize();
}

async function pictureOrder(args: PictureArgs) {
  const asset = assetArg(await getWorkspace(), args.item);
  const kind = PICTURE_KIND[asset.kind];
  if (!kind) throw new Error(NO_PRODUCT_PICTURES);
  if (asset.images.length + (picturesInFlight.get(asset.id) ?? 0) >= MAX_CHARACTER_IMAGES) {
    throw new Error(fullText(asset));
  }
  const referenceNumber = args.reference ?? (asset.images.length ? 1 : 0);
  const referenceImage = referenceNumber ? asset.images[referenceNumber - 1] : undefined;
  if (referenceNumber && !referenceImage) {
    throw new Error(`${asset.name} có ${asset.images.length} ảnh.`);
  }
  if (args.change && !referenceImage) throw new Error("change cần một ảnh mẫu (reference).");
  if (args.change && !isChangeFor(kind, args.change)) {
    throw new Error(`change "${args.change}" không dùng được cho ${KIND_NAME[asset.kind]}.`);
  }
  const text = cleanPictureText(asset.description);
  if (!referenceImage && !text) {
    throw new Error(`${asset.name} chưa có mô tả: viết mô tả bằng update_library_item trước.`);
  }
  const referencePath = referenceImage ? join(assetDir(asset.id), referenceImage.file) : null;
  const model = args.model ?? DEFAULT_PICTURE_MODEL;
  const shape = args.shape ?? DEFAULT_PICTURE_SHAPE;
  const usd = picturePriceUsd(
    model,
    shape,
    referencePath ? referenceSize(referencePath) : undefined,
  );
  const change = referenceImage ? (args.change ?? null) : null;
  return {
    asset,
    usd,
    referenceNumber: referenceImage ? referenceNumber : 0,
    order: { kind, text, name: asset.name, model, shape, change, referencePath },
  };
}

type PictureOrder = Awaited<ReturnType<typeof pictureOrder>>;

const angleOf = (kind: PictureKind, change: PictureChange | null): AngleId | undefined =>
  kind === "character" && change && ANGLES.includes(change as CoreAngle)
    ? (change as CoreAngle)
    : undefined;

interface VoiceArgs {
  item: string;
  model?: VoiceModelId;
  sentence?: string;
}

async function voiceAsk(args: VoiceArgs) {
  const asset = assetArg(await getWorkspace(), args.item, "character");
  const text = cleanVoiceText(asset.voice);
  if (!text) throw new Error(`${asset.name} chưa có mô tả giọng: viết bằng update_library_item.`);
  const model = args.model ?? DEFAULT_VOICE_MODEL;
  const spoken = cleanSpoken(args.sentence);
  return {
    asset,
    usd: voiceSampleUsd(model, spoken),
    ask: {
      text,
      character: guessVoiceTraits(asset.name, asset.description),
      model,
      spoken,
      variant: nextVariant(voiceTakesOf(asset).takes, model),
    },
  };
}

type VoiceOrder = Awaited<ReturnType<typeof voiceAsk>>;

const assetState = (asset: Readonly<Asset>) =>
  [
    asset.id,
    asset.updatedAt,
    asset.images.map((i) => i.id).join(","),
    asset.voiceSample ?? "",
  ].join(":");

const picturePlanOf = ({ asset, usd, referenceNumber, order }: PictureOrder) => ({
  usd,
  state: [
    assetState(asset),
    asset.description,
    order.model,
    order.shape,
    referenceNumber,
    order.change ?? "",
  ].join(":"),
});

const voicePlanOf = ({ asset, usd, ask }: VoiceOrder) => ({
  usd,
  state: [assetState(asset), ask.text, ask.model, ask.spoken, ask.variant].join(":"),
});

const NAME_ARG = z.string().trim().min(1).max(80);
const DESCRIPTION_ARG = z
  .string()
  .max(MAX_PICTURE_PROMPT_CHARS)
  .describe(
    "Mô tả ngoại hình (nhân vật) hoặc nơi chốn (bối cảnh); ảnh được tạo từ mô tả này. Tiếng Việt hoặc tiếng Anh.",
  );
const VOICE_ARG = z
  .string()
  .max(MAX_VOICE_CHARS)
  .describe(
    "Mô tả giọng của nhân vật: giới tính, tuổi, vùng miền, chất giọng. Bỏ trống thì ứng dụng tự đặt theo mô tả.",
  );
const HANDLE_ARG = z
  .string()
  .min(1)
  .max(40)
  .describe("Mã gắn thẻ: chữ thường không dấu, số, dấu gạch ngang; bỏ trống thì đặt theo tên");

function handleOf(asked: string | undefined, name: string): string {
  const handle = asked ? cleanHandleInput(asked.replace(/^@/, "")) : toHandle(name);
  if (!HANDLE_PATTERN.test(handle)) {
    throw new Error("Mã gắn thẻ chỉ dùng chữ thường không dấu, số và dấu gạch ngang.");
  }
  return handle;
}

async function starterLines(kind: StarterKind, title: string): Promise<string> {
  const ids = await addStarters({ force: true, kind });
  const { assets } = await getWorkspace();
  const lines = assets.filter((a) => a.kind === kind && ids.includes(a.id)).map(libraryLine);
  return `${title} trong Thư viện, người dùng thấy ngay:\n${lines.join("\n")}`;
}

export const LIBRARY_TOOLS: readonly OutsideTool[] = [
  defineOutside({
    name: "create_library_item",
    description:
      "Tạo nhân vật hoặc bối cảnh mới trong Thư viện, như nút thêm trong Thư viện của M5 Studio. Miễn phí; chưa có ảnh và giọng. Sau đó make_library_picture (ảnh) và make_voice (giọng nhân vật), cả hai tốn tiền và có báo giá. Nhân vật chỉ có giọng (người dẫn chuyện) tạo được; video cần ảnh cho mọi nhân vật có lời thoại, trừ thể loại chỉ nghe giọng. Sản phẩm cần ảnh gốc từ máy người dùng nên chỉ tạo được trong M5 Studio.",
    shape: {
      kind: z.enum(["character", "place"]),
      name: NAME_ARG,
      handle: HANDLE_ARG.optional(),
      description: DESCRIPTION_ARG.optional(),
      voice: VOICE_ARG.optional(),
    },
    changes: "adds",
    async run(args) {
      const kind = args.kind === "place" ? "environment" : "character";
      if (kind !== "character" && args.voice) throw new Error("Chỉ nhân vật có giọng.");
      const asset = afterAssetSaved(
        await createAsset({
          kind,
          name: args.name,
          handle: handleOf(args.handle, args.name),
          description: args.description ?? "",
          images: [],
          ...(args.voice ? { voice: args.voice } : {}),
        }),
      );
      const next =
        kind === "character"
          ? "Chưa có ảnh và giọng mẫu: make_library_picture, make_voice."
          : "Chưa có ảnh: make_library_picture.";
      return `Đã tạo ${KIND_NAME[kind]} ${itemLine(asset)}. Người dùng thấy ngay trong Thư viện. ${next}${asset.voice ? `\nGiọng: ${asset.voice}` : ""}`;
    },
  }),

  defineOutside({
    name: "add_starter_characters",
    description:
      "Thêm ba nhân vật mẫu có sẵn trong M5 Studio (Linh, Khoa, cô Hạnh) vào Thư viện, mỗi nhân vật đã có ảnh và giọng. Miễn phí, không tạo gì mới; nhân vật mẫu đã có thì giữ nguyên. Dùng khi Thư viện chưa có nhân vật nào để bắt đầu series ngay.",
    shape: {},
    changes: "adds",
    run: () => starterLines("character", "Nhân vật mẫu"),
  }),

  defineOutside({
    name: "add_starter_places",
    description:
      "Thêm bốn bối cảnh mẫu có sẵn trong M5 Studio (Quán cà phê, Phòng khách, Bàn bếp, Studio màu) vào Thư viện, mỗi bối cảnh đã có ảnh. Miễn phí, không tạo gì mới; bối cảnh mẫu đã có thì giữ nguyên. Dùng khi Thư viện chưa có bối cảnh nào để dàn dựng ngay.",
    shape: {},
    changes: "adds",
    run: () => starterLines("environment", "Bối cảnh mẫu"),
  }),

  defineOutside({
    name: "update_library_item",
    description:
      "Sửa một mục Thư viện như hộp sửa trong Thư viện: tên, mã gắn thẻ, mô tả, mô tả giọng (nhân vật), chọn ảnh chính trong các ảnh đã có (cover), chọn giọng mẫu đã có (voice_take, số trong read_library_item). Miễn phí; không xóa ảnh hay giọng nào. Kết quả ghi giá trị trước khi sửa để đổi lại khi người dùng muốn.",
    shape: {
      item: ITEM_ARG,
      name: NAME_ARG.optional(),
      handle: HANDLE_ARG.optional(),
      description: DESCRIPTION_ARG.optional(),
      voice: VOICE_ARG.optional(),
      cover: z.number().int().min(1).optional().describe("Số ảnh đưa lên làm ảnh 1 (ảnh chính)"),
      voice_take: z.number().int().min(1).optional().describe("Số giọng mẫu dùng cho nhân vật"),
    },
    changes: "replaces",
    async run(args) {
      const target = assetArg(await getWorkspace(), args.item);
      const before: string[] = [];
      const saved = await changeAsset(target.id, (asset) => {
        const input = inputOf(asset);
        if ((args.voice !== undefined || args.voice_take) && asset.kind !== "character") {
          throw new Error("Chỉ nhân vật có giọng.");
        }
        if (args.name && args.name !== asset.name) {
          before.push(`Tên: "${asset.name}"`);
          input.name = args.name;
        }
        if (args.handle) {
          const handle = handleOf(args.handle, asset.name);
          if (handle !== asset.handle) before.push(`Mã gắn thẻ: @${asset.handle}`);
          input.handle = handle;
        }
        if (args.description !== undefined && args.description.trim() !== asset.description) {
          before.push(`Mô tả: ${asset.description ? `"${asset.description}"` : "(trống)"}`);
          input.description = args.description;
        }
        if (args.voice !== undefined && args.voice.trim() !== (asset.voice ?? "")) {
          before.push(`Mô tả giọng: "${asset.voice ?? ""}"`);
          input.voice = args.voice;
        }
        if (args.cover && args.cover !== 1) {
          const cover = input.images[args.cover - 1];
          if (!cover) throw new Error(`${asset.name} có ${asset.images.length} ảnh.`);
          before.push(`Ảnh chính: ảnh ${args.cover} lên đầu; ảnh chính cũ thành ảnh 2`);
          input.images = [cover, ...input.images.filter((i) => i !== cover)];
        }
        if (args.voice_take) {
          const { takes, inUse } = voiceTakesOf(asset);
          const take = takes[args.voice_take - 1];
          if (!take) throw new Error(`${asset.name} có ${takes.length} giọng mẫu.`);
          if (take.file !== inUse) {
            before.push(`Giọng mẫu: số ${takes.findIndex((t) => t.file === inUse) + 1}`);
          }
          input.voiceTakes = takes;
          input.voiceSample = take.file;
        }
        return input;
      });
      afterAssetSaved(saved);
      if (!before.length) return `${itemLine(saved)} đã đúng như vậy, không có gì đổi.`;
      return `Đã sửa ${itemLine(saved)}. Người dùng thấy ngay trong Thư viện.\nTrước khi sửa:\n${before.map((l) => `- ${l}`).join("\n")}`;
    },
  }),

  defineOutside({
    name: "make_library_picture",
    description: `Tạo thêm một ảnh cho nhân vật hoặc bối cảnh trong Thư viện, như nút Tạo ảnh trong Thư viện: ảnh làm từ mô tả của mục (sửa mô tả bằng update_library_item), từ ảnh mẫu là ảnh 1 khi mục đã có ảnh để giữ đúng người hoặc nơi đó. Ảnh mới được thêm vào, không thay ảnh nào; tối đa ${MAX_CHARACTER_IMAGES} ảnh. Chọn ảnh chính bằng update_library_item cover. TỐN TIỀN. Lần gọi đầu (không có quote) chỉ báo giá: báo người dùng, chỉ khi họ đồng ý mới gọi lại với quote. Sản phẩm không dùng ảnh AI.`,
    shape: {
      item: ITEM_ARG,
      model: z
        .preprocess(currentPictureModelId, z.enum(PICTURE_MODEL_IDS))
        .optional()
        .describe(
          `Mô hình ảnh; bỏ trống là Tự động (${pictureModel(DEFAULT_PICTURE_MODEL).name}). Có: ${pictureModelsText}`,
        ),
      shape: z
        .enum(PICTURE_SHAPES)
        .optional()
        .describe(`Tỉ lệ ảnh, mặc định ${DEFAULT_PICTURE_SHAPE}`),
      reference: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "Số ảnh dùng làm ảnh mẫu; mặc định 1 khi mục đã có ảnh. 0: không dùng ảnh mẫu, ảnh mới sẽ là một người hoặc nơi khác",
        ),
      change: z
        .enum([...ANGLES, ...PLACE_CHANGES])
        .optional()
        .describe(
          "Đổi gì so với ảnh mẫu: nhân vật closeup, three-quarter, full-body; bối cảnh other-angle, morning, sunset, night",
        ),
    },
    changes: "adds",
    async price(args) {
      const picture = await pictureOrder(args);
      const { asset, referenceNumber, order } = picture;
      const from = referenceNumber
        ? `từ ảnh ${referenceNumber}${order.change ? `, ${CHANGE_LABEL[order.change]}` : ""}`
        : asset.images.length
          ? "từ mô tả, không dùng ảnh mẫu: sẽ là một người hoặc nơi khác"
          : "từ mô tả";
      return {
        what: `Tạo 1 ảnh cho ${itemLine(asset)} bằng ${pictureModel(order.model).name}, tỉ lệ ${order.shape}, ${from}. Ảnh được thêm thành ảnh ${asset.images.length + 1}.`,
        ...picturePlanOf(picture),
      };
    },
    async run(args, quoted) {
      const picture = await pictureOrder(args);
      const plan = picturePlanOf(picture);
      assertPlanHolds(quoted, plan);
      const { asset, order } = picture;
      const release = holdPictureSlot(asset, plan.state);
      try {
        const made = await makePicture(order);
        const angle = angleOf(order.kind, order.change);
        const saved = await changeAsset(asset.id, (current) => {
          if (current.images.length >= MAX_CHARACTER_IMAGES) throw new Error(fullText(current));
          const input = inputOf(current);
          input.images.push({
            source: "staged",
            id: made.image.id,
            origin: "ai",
            made: made.made,
            ...(angle ? { angle } : {}),
          });
          return input;
        });
        afterAssetSaved(saved);
        const number = saved.images.length;
        return `Đã thêm ảnh ${number} cho ${itemLine(saved)}${made.made.costUsd ? `, khoảng ${formatCost(made.made.costUsd)}` : ""}. Người dùng thấy ngay trong Thư viện. Xem bằng view_library_picture picture ${number}; làm ảnh chính bằng update_library_item cover ${number}.`;
      } finally {
        release();
      }
    },
  }),

  defineOutside({
    name: "make_voice",
    description: `Tạo một giọng mẫu cho nhân vật từ mô tả giọng của nhân vật (sửa bằng update_library_item voice), như nút Tạo giọng trong Thư viện. Giọng mới được dùng ngay cho nhân vật; giọng mẫu trước vẫn giữ để chọn lại (update_library_item voice_take). TỐN TIỀN. Lần gọi đầu (không có quote) chỉ báo giá: báo người dùng, chỉ khi họ đồng ý mới gọi lại với quote.`,
    shape: {
      item: ITEM_ARG,
      model: z
        .enum(VOICE_MODEL_IDS)
        .optional()
        .describe(
          `Mô hình giọng; bỏ trống là Tự động (${voiceModel(DEFAULT_VOICE_MODEL).name}). Có: ${voiceModelsText}`,
        ),
      sentence: z
        .string()
        .max(MAX_SPOKEN_CHARS)
        .optional()
        .describe("Câu đọc mẫu, tiếng Việt, ít nhất 20 ký tự; bỏ trống là câu mặc định"),
    },
    changes: "adds",
    async price(args) {
      const voice = await voiceAsk(args);
      const { asset, ask } = voice;
      return {
        what: `Tạo giọng mẫu cho ${itemLine(asset)} bằng ${voiceModel(ask.model).name}, theo mô tả giọng "${ask.text}", đọc câu "${ask.spoken}". Giọng mới được dùng cho ${asset.name}.`,
        ...voicePlanOf(voice),
      };
    },
    async run(args, quoted) {
      const voice = await voiceAsk(args);
      assertPlanHolds(quoted, voicePlanOf(voice));
      const { asset, ask } = voice;
      const take = await makeTake(ask);
      followVoices();
      const saved = await changeAsset(asset.id, (current) => {
        const { takes } = voiceTakesOf(current);
        return {
          ...inputOf(current),
          voiceTakes: [take, ...takes.filter((t) => t.file !== take.file)],
          voiceSample: take.file,
        };
      });
      afterAssetSaved(saved);
      return `Đã tạo giọng mẫu cho ${itemLine(saved)} bằng ${voiceModel(ask.model).name}${take.costUsd ? `, khoảng ${formatCost(take.costUsd)}` : ""}; đang dùng giọng này. Người dùng nghe được trong Thư viện.`;
    },
  }),
];
