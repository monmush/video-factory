export type BoardLayout = "gallery" | "list";

const GALLERY_DEFAULT_MAX = 6;

export const layoutFor = (
  count: number,
  preferred: BoardLayout | null,
  chosenHere: BoardLayout | null = null,
): BoardLayout => chosenHere ?? preferred ?? (count > GALLERY_DEFAULT_MAX ? "list" : "gallery");
