import type { Script } from "@shared/ipc";
import type { VideoJob } from "@shared/video-job";
import type { DragEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import type { LineSaved } from "@/lib/board-notice";

export interface FocusRequest {
  id: string;
}

export interface CardActions {
  duplicate: (ids: string[]) => void;
  variant: (id: string, direction?: string) => void;
  pin: (id: string, pinned: boolean) => void;
  remove: (id: string) => void;
  retry: (id: string) => void;
  toggleRef: (id: string) => void;
  open: (id: string) => void;
  removeMany: (ids: string[]) => void;
  pinMany: (ids: string[], pinned: boolean) => void;
  refMany: (ids: string[]) => void;
  customise: (id: string) => void;
  edit: (id: string) => void;
  setProduct: (id: string, productId: string | null) => void;
  editLine: (id: string, edit: LineEdit) => Promise<LineSaved | null | "failed">;
  removeLine: (id: string, removal: Omit<LineEdit, "text">) => Promise<boolean>;
  stageMany: (ids: string[]) => void;
}

export interface LineEdit {
  index: number;
  was: string;
  text: string;
}

export interface SavingLine extends LineEdit {
  at: string;
  inPlace: boolean;
  sent: boolean;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SharedProps {
  sessionId: string;
  overBudgetUsd: (id: string) => number | null;
  seriesProductIds: readonly string[];
  seriesTargetSec: number;
  sourceOf: (id: string) => Script | undefined;
  jobOf: (id: string) => VideoJob | null | undefined;
  refs: string[];
  actions: CardActions;
  onCardKey: (e: KeyboardEvent<HTMLElement>, id: string) => void;
  selected: string[];
  onSelectClick: (e: MouseEvent, id: string) => boolean;
  toggleSelected: (id: string) => void;
  dragProps: (
    script: Script,
    number: number,
  ) => {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onDragStart: (e: DragEvent<HTMLElement>) => void;
  };
  customiseId: string | null;
  clearCustomise: () => void;
}
