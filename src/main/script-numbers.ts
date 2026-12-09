import { nearestNumbers, scriptByNumber, scriptNumber } from "../shared/board";
import type { Script } from "../shared/ipc";

const listed = (numbers: number[]) => numbers.map((n) => `#${n}`).join(", ");
const titled = (s: Script) => `#${scriptNumber(s)} ${s.title || "(chưa có tiêu đề)"}`;

export function missingNumbersText(scripts: readonly Script[], missing: number[]): string {
  const near = nearestNumbers(scripts, missing[0] ?? 0);
  return `Không có kịch bản ${listed(missing)}: số của kịch bản không đổi, số đã xóa không dùng lại.${
    near.length ? ` Gần nhất: ${near.map(titled).join("; ")}.` : " Bảng chưa có kịch bản."
  } Hỏi lại người dùng nếu chưa chắc là kịch bản nào.`;
}

export function scriptsByNumber(scripts: readonly Script[], numbers: number[]): Script[] {
  const missing = numbers.filter((n) => !scriptByNumber(scripts, n));
  if (missing.length) throw new Error(missingNumbersText(scripts, missing));
  return numbers.map((n) => scriptByNumber(scripts, n) as Script);
}
