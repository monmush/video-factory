import { formatCost } from "../../shared/credits";

export const DEFAULT_DAILY_LIMIT_USD = 50;

export interface DaySpent {
  day: string;
  usd: number;
}

export interface SpendStore {
  load(): DaySpent | null;
  save(spent: DaySpent): void;
}

export interface SpendLimitOptions {
  limitUsd(): number;
  now?: () => Date;
  store: SpendStore;
}

const pad = (n: number) => String(n).padStart(2, "0");

export const localDay = (at: Date) =>
  `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

const WHERE = "Cài đặt → Claude Desktop";

export const spendingOffText = () =>
  `Người dùng đã tắt việc tốn tiền từ AI ngoài (giới hạn mỗi ngày ${formatCost(0)} ở ${WHERE}).`;

export const overLimitText = (limit: number, left: number, usd: number) =>
  `Vượt giới hạn mỗi ngày cho việc AI ngoài bắt đầu: giới hạn ${formatCost(limit)}, hôm nay còn ${formatCost(left)}, việc này khoảng ${formatCost(usd)}. Người dùng đổi giới hạn ở ${WHERE}, hoặc tự làm trong M5 Studio.`;

export function spendLimit({ limitUsd, now = () => new Date(), store }: SpendLimitOptions) {
  let spent: DaySpent | null = store.load();

  const today = (): DaySpent => {
    const day = localDay(now());
    if (spent?.day !== day) spent = { day, usd: 0 };
    return spent;
  };

  const state = () => {
    const limit = Math.max(0, limitUsd());
    const usd = today().usd;
    return { limit, spent: usd, left: Math.max(0, limit - usd) };
  };

  const record = (usd: number) => {
    const current = today();
    spent = { day: current.day, usd: Math.max(0, current.usd + usd) };
    store.save(spent);
  };

  const refusal = (usd: number): string | null => {
    const { limit, left } = state();
    if (limit === 0) return spendingOffText();
    return usd > left + 0.000001 ? overLimitText(limit, left, usd) : null;
  };

  return {
    state,
    refusal,
    reserve(usd: number): string | null {
      const refused = refusal(usd);
      if (refused) return refused;
      record(usd);
      return null;
    },
    release(usd: number) {
      if (usd > 0) record(-usd);
    },
  };
}

export type SpendLimit = ReturnType<typeof spendLimit>;
