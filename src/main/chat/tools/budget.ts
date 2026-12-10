import { z } from "zod";
import { MAX_TARGET_SEC, MIN_TARGET_SEC } from "../../../shared/board";
import { kindsMade } from "../../../shared/cost/before-staging";
import { ceilingOfBudget, fitsBudget } from "../../../shared/cost/budget";
import { formatCost } from "../../../shared/credits";
import { isSpeakerUnseen } from "../../../shared/formats";
import type { Script, Series } from "../../../shared/ipc";
import { groupNote } from "../../../shared/model-groups";
import {
  currentModelId,
  KIND_LABEL,
  MODEL_KIND_ORDER,
  MODEL_KINDS,
  type ModelChoice,
  type ModelKind,
  withModel,
} from "../../../shared/models";
import { findOne, SERIES_WORDS } from "../../agent/lookup";
import * as board from "../../board";
import {
  batchBudget,
  budgetOf,
  budgetPrices,
  fitToBudget,
  modelsInEffectText,
  pricesText,
  seriesPricesText,
  setBudget,
  shortenScripts,
} from "../../budget";
import { saveSeriesChange } from "../../series-actions";
import { getWorkspace } from "../../store";
import * as video from "../../video/runner";
import { define } from "./define";
import { list, numberOf, pick, seriesOf, stagingStarts } from "./helpers";

const SERIES_REF_ARG = z.string().min(1).describe("id hoặc tên series (list_series)");

const NEEDS_SERIES_OR_SESSION = "Cần series (id từ list_series) hoặc session.";

function needSeries(series: string | undefined): string {
  if (!series) throw new Error(NEEDS_SERIES_OR_SESSION);
  return series;
}

async function seriesRef(ref: string): Promise<Series> {
  return findOne((await getWorkspace()).series, ref, SERIES_WORDS);
}

async function budgetSetText(
  seriesId: string,
  usd: number | null,
  seconds: number | undefined,
): Promise<string> {
  const saved = await setBudget(seriesId, usd, seconds);
  const models = modelsInEffectText(await budgetPrices(seriesId), saved);
  if (!saved.budget) {
    return `Đã bỏ ngân sách. Video không còn trần theo ngân sách. Mô hình: ${models}.`;
  }
  const price = fitsBudget(saved.videoUsd, saved.budget.usd)
    ? `Khoảng ${formatCost(saved.videoUsd)} một video`
    : `Khoảng ${formatCost(saved.videoUsd)} một video, vượt ngân sách: xem cách sửa bằng read_prices và hỏi người dùng`;
  return `Đã đặt ngân sách ${formatCost(saved.budget.usd)} mỗi video. Độ dài series ${saved.targetSec} giây. Mô hình: ${models}. ${price}; trần khi tạo ${formatCost(ceilingOfBudget(saved.budget.usd))}. Video đang tạo giữ trần cũ.`;
}

const AUTO_ARG = "auto";

const choiceText = (model: ModelChoice) => {
  const note = groupNote(model);
  return note ? `${model.id} (${note})` : model.id;
};

const MODEL_IDS_TEXT = MODEL_KINDS.map(
  ({ kind, models }) => `${kind}: ${models.map(choiceText).join(", ")}`,
).join("; ");

async function modelsSetText(seriesId: string, kind: ModelKind, model: string): Promise<string> {
  const id = model === AUTO_ARG ? null : (currentModelId(kind, model) ?? null);
  if (model !== AUTO_ARG && id === null) {
    throw new Error(`Không có mô hình ${model} cho ${KIND_LABEL[kind]}.`);
  }
  const series = await saveSeriesChange(seriesId, (current) => {
    if (!kindsMade(!isSpeakerUnseen(current.format)).includes(kind)) {
      throw new Error(`Thể loại của series này không dùng ${KIND_LABEL[kind]}.`);
    }
    return { models: withModel(current.models, kind, id) };
  });
  const saved = await budgetOf(series.id);
  const models = modelsInEffectText(await budgetPrices(series.id), saved);
  return `Đã đổi. Mô hình: ${models}. Khoảng ${formatCost(saved.videoUsd)} một video. Video đã bắt đầu tạo giữ mô hình cũ.`;
}

export const budgetTools = [
  define({
    name: "read_prices",
    description:
      "Đọc giá: giá từng kịch bản (giá sau dàn dựng nếu đã dàn dựng, còn lại ước tính theo độ dài), ngân sách mỗi video và trần khi tạo, tổng cả lô, video nào vượt ngân sách hay đang chờ ở trần, mô hình đang dùng, giá mỗi video của series như dòng Giá mỗi video ở trang series (vượt ngân sách thì kèm cách sửa), giá một video theo độ dài với mô hình đang dùng, và với mỗi loại mô hình thể loại này dùng, giá một video theo từng mô hình kèm giá riêng của mô hình đó (mỗi giây, mỗi ảnh hoặc mỗi đoạn, như trong menu Mô hình). amount: số tiền một video để biết làm được dài nhất bao nhiêu giây và với mô hình nào. series: id hoặc tên series khác (list_series); khi đó chỉ có ngân sách và giá theo mô hình và độ dài của series đó, không cần phiên. Đọc giá này trước khi nói về tiền hay đề xuất độ dài và mô hình.",
    shape: {
      amount: z.number().positive().max(100).optional(),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Xem giá",
    cost: "free",
    reach: "chat-and-outside",
    readOnly: true,
    async run({ amount, series }, host) {
      host.label("Xem giá");
      const own = (await seriesOf(host.sessionId)).series;
      const asked = series ? await seriesRef(series) : own;
      return asked.id === own.id
        ? pricesText(host.sessionId, amount)
        : seriesPricesText(asked.id, amount);
    },
    async withoutSession({ amount, series }) {
      return seriesPricesText((await seriesRef(needSeries(series))).id, amount);
    },
  }),

  define({
    name: "set_budget",
    description: `Đặt hay bỏ ngân sách mỗi video của series, như ô Ngân sách trong cài đặt series: chỉ số tiền. Miễn phí. usd null là bỏ ngân sách (loại để Tự động về mô hình mặc định). Đặt số tiền không đổi độ dài và không đổi mô hình người dùng đã chọn; loại để Tự động lấy mô hình tốt nhất vừa ngân sách. Số tiền nhỏ hơn giá video hiện tại vẫn được lưu; khi đó giá mỗi video vượt ngân sách: đọc read_prices để biết cách sửa, rồi hỏi người dùng. Độ dài thuộc định hướng series (target_seconds của update_series_direction hay update_series), không thuộc ngân sách; seconds ở đây chỉ còn để tương thích và đi đúng đường đó (độ dài không vừa ngân sách bị từ chối kèm giá). series: id hoặc tên series (list_series), bỏ trống là series của phiên này; ngân sách thuộc series nên không cần phiên. Mỗi video không bao giờ tự chi quá trần (ngân sách cộng phần dự phòng); hết trần thì video chờ người dùng giữ Tiếp tục. Trả về mô hình đang dùng (Tự động hay người dùng chọn) và giá một video.`,
    shape: {
      usd: z.number().positive().max(100).nullable(),
      seconds: z.number().int().min(MIN_TARGET_SEC).max(MAX_TARGET_SEC).optional(),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Đặt ngân sách",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ usd, seconds, series }, host) {
      const target = series ? await seriesRef(series) : (await seriesOf(host.sessionId)).series;
      host.label(usd === null ? "Bỏ ngân sách" : `Ngân sách ${formatCost(usd)}`);
      return budgetSetText(target.id, usd, seconds);
    },
    async withoutSession({ usd, seconds, series }) {
      return budgetSetText((await seriesRef(needSeries(series))).id, usd, seconds);
    },
  }),

  define({
    name: "set_models",
    description: `Chọn mô hình của series cho một loại, như menu Mô hình ở trang series. Miễn phí. kind: image (Hình ảnh), speech (Video nhân vật nói), motion (Video cảnh quay), sound (Hiệu ứng âm thanh); thể loại không có nhân vật nói trên hình (kể chuyện có giọng đọc, video không lộ mặt) không dùng speech. model: auto (Tự động: không có ngân sách là mô hình mặc định, có ngân sách là mô hình tốt nhất vừa ngân sách) hoặc id mô hình (${MODEL_IDS_TEXT}). Series có ngân sách thì mô hình làm video vượt ngân sách bị từ chối kèm giá và ngân sách; giá từng mô hình xem bằng read_prices. Chỉ đổi khi người dùng chọn. Video đã bắt đầu tạo giữ mô hình cũ. series: id hoặc tên series, bỏ trống là series của phiên này.`,
    shape: {
      kind: z.enum(MODEL_KIND_ORDER as [ModelKind, ...ModelKind[]]),
      model: z.string().min(1),
      series: SERIES_REF_ARG.optional(),
    },
    pending: "Đổi mô hình",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ kind, model, series }, host) {
      const target = series ? await seriesRef(series) : (await seriesOf(host.sessionId)).series;
      host.label("Đổi mô hình");
      return modelsSetText(target.id, kind, model);
    },
    async withoutSession({ kind, model, series }) {
      return modelsSetText((await seriesRef(needSeries(series))).id, kind, model);
    },
  }),

  define({
    name: "fit_to_budget",
    description:
      "Đưa các video đã dàn dựng mà vượt ngân sách về ngân sách, như nút Đưa về ngân sách: kịch bản dài hơn độ dài của series được rút gọn trước (giữ ý chính và câu chốt), rồi dàn dựng lại với ít ảnh và ít giây chuyển động hơn. Miễn phí (dùng Claude của người dùng). Chỉ cho video chưa bắt đầu tạo. Dàn dựng lại xong có thể vẫn vượt: xem bằng read_prices, rồi hỏi người dùng giữ nguyên (keep_over_budget) hay sửa kịch bản. Không tự gọi lại nhiều lần.",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30) },
    pending: "Đưa về ngân sách",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers }, host) {
      const { ordered, scripts } = await pick(host.sessionId, numbers);
      host.label(`Đưa ${list(numbers)} về ngân sách`);
      const report = await fitToBudget(
        host.sessionId,
        scripts.map((s) => s.id),
      );
      const numbersOf = (ids: readonly string[]) => list(ids.map((id) => numberOf(ordered, id)));
      const skipped = scripts.filter(
        (s) => !report.restaged.includes(s.id) && !report.notShortened.includes(s.id),
      );
      return [
        report.shortened.length ? `Đã rút gọn ${numbersOf(report.shortened)}.` : "",
        report.notShortened.length
          ? `${numbersOf(report.notShortened)} chưa rút gọn được nên chưa dàn dựng lại.`
          : "",
        report.restaged.length
          ? `${numbersOf(report.restaged)} đang dàn dựng lại ${stagingStarts(host)}. Xong thì xem giá mới bằng read_prices; nếu vẫn vượt, báo người dùng giá mới.`
          : "",
        skipped.length
          ? `${numbersOf(skipped.map((s) => s.id))} chưa dàn dựng hoặc đã bắt đầu tạo.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "shorten_scripts",
    description:
      "Rút gọn các kịch bản chưa dàn dựng mà giá ước tính vượt ngân sách cho vừa độ dài của series, như nút Rút gọn ở bước Kịch bản: giữ ý chính và câu chốt. Miễn phí (dùng Claude của người dùng). numbers bỏ trống là mọi kịch bản vượt ngân sách theo read_prices. Kịch bản chưa có video được sửa tại chỗ; kịch bản đã bắt đầu tạo video được rút gọn trên bản mới của cùng kịch bản, bản cũ giữ nguyên. Không tự dàn dựng lại. Video đã dàn dựng mà vượt thì dùng fit_to_budget. Xong thì xem giá mới bằng read_prices.",
    shape: { numbers: z.array(z.number().int().min(1)).min(1).max(30).optional() },
    pending: "Rút gọn kịch bản",
    cost: "own-ai",
    destructive: true,
    reach: "chat-and-outside",
    async run({ numbers }, host) {
      const ordered = await board.orderedScripts(host.sessionId);
      const budget = await batchBudget(host.sessionId);
      if (!budget) throw new Error("Series chưa có ngân sách; đặt bằng set_budget.");
      const overByLength = budget.lines.filter((l) => l.over && !l.exact).map((l) => l.scriptId);
      const asked = numbers
        ? (await pick(host.sessionId, numbers)).scripts.map((s) => s.id)
        : overByLength;
      if (!asked.length) return "Không có kịch bản nào vượt ngân sách theo độ dài.";
      const numbersOf = (ids: readonly string[]) => list(ids.map((id) => numberOf(ordered, id)));
      host.label(`Rút gọn ${numbersOf(asked)}`);
      const report = await shortenScripts(host.sessionId, asked, host.log);
      const after = await board.orderedScripts(host.sessionId);
      const versioned = new Set(report.newVersions.map((v) => v.sourceId));
      const inPlace = report.shortened.filter((id) => !versioned.has(id));
      const newVersions = report.newVersions.map(
        (v) => `#${numberOf(ordered, v.sourceId)} trên bản mới #${numberOf(after, v.versionId)}`,
      );
      return [
        inPlace.length ? `Đã rút gọn tại chỗ ${numbersOf(inPlace)}.` : "",
        newVersions.length
          ? `Đã có video nên rút gọn trên bản mới, bản cũ giữ nguyên: ${newVersions.join(", ")}.`
          : "",
        report.notShortened.length
          ? `${numbersOf(report.notShortened)} chưa rút gọn được (không ngắn hơn được); báo người dùng.`
          : "",
        "Không tự dàn dựng lại. Xem giá mới bằng read_prices.",
      ]
        .filter(Boolean)
        .join(" ");
    },
  }),

  define({
    name: "keep_over_budget",
    description:
      "Người dùng đồng ý cho một video đã dàn dựng được vượt ngân sách, như nút Giữ nguyên. Cũng dùng cho video bắt đầu trước khi có ngân sách mà phần đã chi cộng phần còn lại vượt. Miễn phí, chưa tạo gì; sau đó video tạo được bằng make_videos với giá của nó (trần là đã chi cộng giá còn lại, cộng phần dự phòng). Chỉ gọi khi người dùng nói rõ.",
    shape: { number: z.number().int().min(1) },
    pending: "Giữ nguyên",
    cost: "free",
    destructive: true,
    reach: "chat-and-outside",
    async run({ number }, host) {
      const { scripts } = await pick(host.sessionId, [number]);
      const script = scripts[0] as Script;
      host.label(`Giữ nguyên #${number}`);
      const kept = await video.keepOverBudget(host.sessionId, script.id);
      return kept
        ? `Video #${number} được giữ nguyên dù vượt ngân sách. Tạo bằng make_videos; trần là tổng giá của nó cộng phần dự phòng.`
        : `Video #${number} chưa dàn dựng, đang tạo hoặc đã có trần nên không đổi gì.`;
    },
  }),
] as const;
