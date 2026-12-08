import { formatCost } from "../../shared/credits";

export const DEFAULT_DAILY_LIMIT_USD = 50;

export interface DaySpent {
  day: string;
  usd: number;
}

export const UNREADABLE = "unreadable";

export type StoredSpent = DaySpent | null | typeof UNREADABLE;

export interface SpendStore {
  load(): StoredSpent;
  save(spent: DaySpent): Promise<void>;
}

export interface SpendLimitOptions {
  limitUsd(): number;
  now?: () => Date;
  store: SpendStore;
}

export interface Reservation {
  day: string;
  usd: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export const localDay = (at: Date) =>
  `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

const WHERE = "Cài đặt → Claude Desktop";

export const spendingOffText = () =>
  `Người dùng đã tắt việc tốn tiền từ AI ngoài (giới hạn mỗi ngày ${formatCost(0)} ở ${WHERE}).`;

export const overLimitText = (limit: number, left: number, usd: number) =>
  `Vượt giới hạn mỗi ngày cho việc AI ngoài bắt đầu: giới hạn ${formatCost(limit)}, hôm nay còn ${formatCost(left)}, việc này khoảng ${formatCost(usd)}. Người dùng đổi giới hạn ở ${WHERE}, hoặc tự làm trong M5 Studio.`;

export const UNREADABLE_TEXT = `Không đọc được số tiền AI ngoài đã chi hôm nay, nên tạm dừng việc tốn tiền từ ngoài. Người dùng mở ${WHERE} để xem.`;

export const UNSAVED_TEXT =
  "Chưa ghi được số tiền AI ngoài sắp chi, nên chưa bắt đầu. Thử lại sau, hoặc làm trong M5 Studio.";

export function spendLimit({ limitUsd, now = () => new Date(), store }: SpendLimitOptions) {
  const loaded = store.load();
  let unreadable = loaded === UNREADABLE;
  let spent: DaySpent | null = loaded === UNREADABLE ? null : loaded;
  let queue: Promise<unknown> = Promise.resolve();

  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const today = (): DaySpent => {
    const day = localDay(now());
    return spent?.day === day ? spent : { day, usd: 0 };
  };

  const state = () => {
    const limit = Math.max(0, limitUsd());
    const usd = today().usd;
    return { limit, spent: usd, left: Math.max(0, limit - usd), unreadable };
  };

  const refusal = (usd: number): string | null => {
    const { limit, left } = state();
    if (unreadable) return UNREADABLE_TEXT;
    if (limit === 0) return spendingOffText();
    return usd > left + 0.000001 ? overLimitText(limit, left, usd) : null;
  };

  const write = async (next: DaySpent) => {
    await store.save(next);
    spent = next;
  };

  return {
    state,
    refusal,
    reserve(usd: number): Promise<Reservation | string> {
      return serial(async () => {
        const refused = refusal(usd);
        if (refused) return refused;
        const current = today();
        try {
          await write({ day: current.day, usd: current.usd + usd });
        } catch {
          return UNSAVED_TEXT;
        }
        return { day: current.day, usd };
      });
    },
    release(reservation: Reservation, usd: number = reservation.usd): Promise<void> {
      return serial(async () => {
        const current = today();
        const back = Math.min(usd, reservation.usd);
        if (reservation.day !== current.day || back <= 0 || unreadable) return;
        await write({ day: current.day, usd: Math.max(0, current.usd - back) });
      });
    },
    startOver(): Promise<void> {
      return serial(async () => {
        await write({ day: localDay(now()), usd: 0 });
        unreadable = false;
      });
    },
  };
}

export type SpendLimit = ReturnType<typeof spendLimit>;
