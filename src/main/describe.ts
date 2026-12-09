import type { AssetKind, DescribeResult } from "../shared/ipc";
import { askClaudeCode } from "./claude-code";
import { uploadImages } from "./fal-upload";
import { fileHash, orderIdentity, orderPaid } from "./paid-order";
import { falClient, providerMode } from "./providers";
import { readSettings } from "./settings";
import { askText } from "./text-ai";
import { logUsage } from "./usage";

const FAL_ENDPOINT = "openrouter/router/vision";
const FAL_MODEL = "google/gemini-2.5-flash";
const MAX_IMAGES = 4;

const PROMPTS: Record<
  AssetKind,
  { system: string; user: (name: string) => string; fixture: string }
> = {
  character: {
    system: `Bạn viết mô tả nhân vật để dùng làm chỉ dẫn cho mô hình tạo ảnh và video.
Chỉ mô tả bản thân nhân vật nhìn thấy trong ảnh: giới tính, độ tuổi ước chừng, khuôn mặt, kiểu tóc, vóc dáng, trang phục, phụ kiện và màu sắc chủ đạo.
Câu đầu tiên luôn nói rõ là nam hay nữ và tuổi ước chừng bằng số, ví dụ "Người đàn ông khoảng 70 tuổi" hoặc "Cô gái khoảng 25 tuổi".
Không mô tả bối cảnh, ánh sáng hay tư thế. Không đoán tiểu sử, tính cách hay tên. Nếu các ảnh là cùng một người ở nhiều góc, gộp thành một mô tả.
Viết bằng tiếng Việt tự nhiên, một đoạn duy nhất gồm 2–4 câu ngắn, không dùng markdown, không gạch đầu dòng.`,
    user: (name) =>
      name.trim()
        ? `Mô tả ngoại hình nhân vật "${name.trim()}" trong các ảnh này.`
        : "Mô tả ngoại hình nhân vật trong các ảnh này.",
    fixture:
      "[Mô tả mẫu] Khi gọi AI thật, phần này sẽ mô tả độ tuổi, khuôn mặt, kiểu tóc, vóc dáng, trang phục và màu sắc chủ đạo của nhân vật trong ảnh.",
  },
  environment: {
    system: `Bạn viết mô tả bối cảnh để dùng làm chỉ dẫn cho mô hình tạo ảnh và video.
Chỉ mô tả không gian nhìn thấy trong ảnh: loại địa điểm, kiến trúc, đồ vật và vật liệu chính, cây cối, thời điểm trong ngày, ánh sáng, bảng màu và không khí chung.
Không mô tả người hay sản phẩm có trong ảnh. Nếu các ảnh là cùng một nơi ở nhiều góc, gộp thành một mô tả.
Viết bằng tiếng Việt tự nhiên, một đoạn duy nhất gồm 2–4 câu ngắn, không dùng markdown, không gạch đầu dòng.`,
    user: (name) =>
      name.trim()
        ? `Mô tả bối cảnh "${name.trim()}" trong các ảnh này.`
        : "Mô tả bối cảnh trong các ảnh này.",
    fixture:
      "[Mô tả mẫu] Khi gọi AI thật, phần này sẽ mô tả địa điểm, kiến trúc, đồ vật, ánh sáng, bảng màu và không khí của bối cảnh trong ảnh.",
  },
  product: {
    system: `Bạn viết mô tả sản phẩm để dùng làm chỉ dẫn cho mô hình tạo ảnh và video. Độ chính xác về thương hiệu là bắt buộc.
Chỉ mô tả những gì nhìn thấy trong ảnh: loại bao bì, hình dạng, chất liệu, kích thước tương đối, màu sắc, họa tiết, vị trí logo.
Chép lại chính xác từng chữ đọc rõ trên bao bì và đặt trong ngoặc kép. Chữ nào không đọc rõ thì ghi "chữ không đọc rõ", tuyệt đối không đoán.
Không suy đoán hương vị, công dụng, thành phần, giá, nguồn gốc hay những mặt không có trong ảnh. Không mô tả bối cảnh hay ánh sáng.
Viết bằng tiếng Việt tự nhiên, một đoạn duy nhất gồm 2–4 câu ngắn, không dùng markdown, không gạch đầu dòng.`,
    user: (name) =>
      name.trim()
        ? `Mô tả sản phẩm "${name.trim()}" trong các ảnh này.`
        : "Mô tả sản phẩm trong các ảnh này.",
    fixture:
      "[Mô tả mẫu] Khi gọi AI thật, phần này sẽ mô tả bao bì, hình dạng, màu sắc và chép lại chính xác chữ đọc được trên nhãn sản phẩm.",
  },
};

const DETAIL_COVERS: Record<AssetKind, string> = {
  character:
    "giới tính, độ tuổi ước chừng bằng số, khuôn mặt, kiểu tóc, vóc dáng, trang phục, phụ kiện và màu sắc chủ đạo. Không mô tả bối cảnh, không đoán tiểu sử hay tính cách",
  environment:
    "loại địa điểm, kiến trúc, đồ vật và vật liệu chính, thời điểm trong ngày, ánh sáng, bảng màu và không khí chung. Nơi đó không có người và không có bao bì sản phẩm; biển hiệu, logo hay chữ thuộc về nơi đó thì giữ đúng như người dùng viết, không tự thêm chữ mới",
  product:
    "loại bao bì, hình dạng, chất liệu, màu sắc, họa tiết, vị trí logo. Không đoán chữ trên nhãn",
};

const detailSystem = (kind: AssetKind) =>
  `Bạn viết lại mô tả ngắn của người dùng thành một mô tả chi tiết, nhìn thấy được, để dùng làm chỉ dẫn cho mô hình tạo ảnh và video.
Giữ đúng và đủ mọi chi tiết người dùng đã viết, không bỏ, không đổi ý. Chỉ thêm chi tiết hợp lý và nhất quán với những gì người dùng viết: ${DETAIL_COVERS[kind]}.
Nếu có ảnh kèm theo, lấy chi tiết từ ảnh; khi ảnh khác với lời người dùng thì theo lời người dùng.
Viết cùng ngôn ngữ với lời người dùng. Một đoạn duy nhất gồm 3–5 câu, không dùng markdown, không gạch đầu dòng, không lời dẫn.`;

const detailPrompt = (name: string, text: string, images: number) =>
  [
    name.trim() ? `Tên: ${name.trim()}` : "",
    `Mô tả của người dùng: ${text}`,
    images ? `Kèm ${images} ảnh.` : "",
  ]
    .filter(Boolean)
    .join("\n");

const DETAIL_FIXTURE =
  "[Mô tả mẫu] Khi gọi AI thật, phần này sẽ viết lại mô tả của bạn chi tiết hơn và giữ mọi điều bạn đã viết.";

export async function describeAsset(
  kind: AssetKind,
  name: string,
  text: string,
  paths: string[],
): Promise<DescribeResult> {
  const typed = text.trim();
  if (paths.length === 0 && !typed) throw new Error("Cần ít nhất một ảnh");
  const prompt = PROMPTS[kind];
  if (!prompt) throw new Error(`Unknown asset kind: ${kind}`);
  const images = paths.slice(0, MAX_IMAGES);
  const purpose = typed ? `detail-${kind}` : `describe-${kind}`;
  const system = typed ? detailSystem(kind) : prompt.system;
  const user = typed ? detailPrompt(name, typed, images.length) : prompt.user(name);

  if (readSettings().textProvider === "claude-code") {
    const answer = await askClaudeCode({ system, prompt: user, imagePaths: images });
    await logUsage({
      provider: "claude-code",
      purpose,
      images: images.length,
      notionalCostUsd: answer.notionalCostUsd,
      durationMs: answer.durationMs,
    });
    return { description: answer.text, source: "claude-code", cost: null };
  }

  if (providerMode() === "fixture") {
    await new Promise((r) => setTimeout(r, 900));
    return {
      description: typed ? `${typed} ${DETAIL_FIXTURE}` : prompt.fixture,
      source: "fixture",
      cost: null,
    };
  }

  if (images.length === 0) {
    const answer = await askText({ system, prompt: user, purpose, temperature: 0.4 });
    return { description: answer.trim(), source: "fal", cost: null };
  }

  const fal = await falClient();
  type Answer = { output: string; usage?: { cost?: number } };
  const data = await orderPaid<Answer, Answer>(
    fal,
    {
      identity: orderIdentity(
        FAL_ENDPOINT,
        FAL_MODEL,
        system,
        user,
        ...(await Promise.all(images.map(fileHash))),
      ),
      kind: "text",
      request: async () => ({
        endpoint: FAL_ENDPOINT,
        input: {
          model: FAL_MODEL,
          prompt: user,
          system_prompt: system,
          image_urls: await uploadImages(fal, images, 1280),
          temperature: 0.4,
        },
      }),
      log: { purpose, model: FAL_MODEL, images: images.length, cost: (d) => d.usage?.cost ?? null },
    },
    async ({ data }) => data,
  );
  return { description: data.output.trim(), source: "fal", cost: data.usage?.cost ?? null };
}
