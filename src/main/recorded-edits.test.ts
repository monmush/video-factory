import { describe, expect, it } from "vitest";
import type { Series, Session, TurnChange, Workspace } from "../shared/ipc";
import type { Note } from "../shared/notes";
import { canUndoIn, isStored, undoIn } from "../shared/turn-changes";
import { joinProducts, recordingNotes, recordMix } from "./recorded-edits";
import { collectTurnChanges } from "./turn-record";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function workspace() {
  const series = { id: "s", productIds: ["p0"], notes: [] as Note[] } as unknown as Series;
  const sessions = [
    { id: "a", seriesId: "s" },
    { id: "b", seriesId: "s" },
  ] as unknown as Session[];
  const ws = { series: [series], sessions, notes: [] as Note[] } as unknown as Workspace;
  let writes: Promise<unknown> = Promise.resolve();
  const mutate = <T>(change: (w: Workspace) => T): Promise<T> => {
    const run = writes.then(async () => {
      await tick();
      return change(ws);
    });
    writes = run.catch(() => undefined);
    return run;
  };
  return { ws, series, sessions, mutate };
}

async function turn(work: () => Promise<unknown>) {
  let kept: TurnChange[] = [];
  await collectTurnChanges(work, async (changes) => {
    kept = changes;
  });
  return kept;
}

const undoAll = (ws: Workspace, changes: TurnChange[]) =>
  [...changes]
    .reverse()
    .filter(isStored)
    .every((c) => undoIn(ws, c));

describe("undo of a turn's changes outside the scripts", () => {
  it("removes only the product its own session added while another session added one too", async () => {
    const { ws, series, mutate } = workspace();
    const [fromA] = await Promise.all([
      turn(async () => {
        await mutate(() => joinProducts(series, ["pA"]));
        await tick();
        await tick();
      }),
      turn(async () => {
        await tick();
        await mutate(() => joinProducts(series, ["pB"]));
      }),
    ]);
    expect(series.productIds).toEqual(["p0", "pA", "pB"]);
    expect(undoAll(ws, fromA)).toBe(true);
    expect(series.productIds).toEqual(["p0", "pB"]);
  });

  it("takes back both the mix and the products the mix added to the series", async () => {
    const { ws, series, sessions, mutate } = workspace();
    const session = sessions[0] as Session;
    const mix = [
      { productId: "p0", share: 50 },
      { productId: "p9", share: 50 },
    ];
    const changes = await turn(() =>
      mutate(() => {
        joinProducts(series, ["p0", "p9"]);
        recordMix(session, mix);
        session.settings = { productMix: mix };
      }),
    );
    expect(undoAll(ws, changes)).toBe(true);
    expect(series.productIds).toEqual(["p0"]);
    expect(session.settings).toBeUndefined();
  });

  it("keeps both products when one call assigns two at once", async () => {
    const { ws, series, mutate } = workspace();
    const changes = await turn(() =>
      Promise.all([
        mutate(() => joinProducts(series, ["p1"])),
        mutate(() => joinProducts(series, ["p2"])),
      ]),
    );
    expect(series.productIds).toEqual(["p0", "p1", "p2"]);
    expect(undoAll(ws, changes)).toBe(true);
    expect(series.productIds).toEqual(["p0"]);
  });

  it("brings back the note a replacement overwrote, and refuses if the new one was edited since", async () => {
    const { ws, mutate } = workspace();
    const lists = (w: Workspace) => [
      { get: () => w.notes ?? [] },
      ...w.series.map((s) => ({ get: () => s.notes ?? [] })),
    ];
    const old: Note = { id: "n", text: "Cũ", area: "script", at: "1" };
    ws.notes = [old];
    const changes = await turn(() =>
      mutate((w) =>
        recordingNotes(w, lists, () => {
          w.notes = [{ ...old, text: "Mới", at: "2" }];
        }),
      ),
    );
    const edited = structuredClone(ws);
    edited.notes = [{ ...old, text: "Sửa tay", at: "3" }];
    expect(changes.filter(isStored).every((c) => canUndoIn(edited, c))).toBe(false);
    expect(undoAll(ws, changes)).toBe(true);
    expect(ws.notes).toEqual([old]);
  });
});
