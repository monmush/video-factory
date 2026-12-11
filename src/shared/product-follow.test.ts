import { describe, expect, it } from "vitest";
import { buildDirection } from "./build-direction";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { costPanel } from "./cost/table";
import type { ScriptLine } from "./ipc";
import type { LiveDirection } from "./live-plan";
import { AUTO_MODELS } from "./models";
import { PACE_OF_VIDEOS_MADE_BEFORE_PACES } from "./pace";
import { followProduct, type NamedProduct, swapName } from "./product-follow";
import { builtinRecipe } from "./recipe";
import { readShotList } from "./shot-list";
import { answer, CTX, LINES, PRODUCTS } from "./shot-list.fixture";
import { applyLivePlan, applyPlan, newJob, type VideoJob } from "./video-job";

const OLD: NamedProduct = { id: "p", name: "Trà Hoa Sen" };
const NEW: NamedProduct = { id: "q", name: "Trà Ô Long" };
const products = new Map([OLD, NEW].map((p) => [p.id, p]));
const product = (id: string) => products.get(id) ?? null;

function plannedJob(named = false): VideoJob {
  const lines: ScriptLine[] = structuredClone(LINES);
  const a = answer();
  if (named) {
    (lines[2] as ScriptLine).text = "Dạ cháu cảm ơn, Trà Hoa Sen ngon lắm ạ.";
    (a.shots?.[4] as { text: string }).text = "Trà Hoa Sen ngon lắm ạ.";
  }
  const { list, errors } = readShotList(a, { ...CTX, lines }, { motion: false });
  expect(errors).toEqual([]);
  const live = buildDirection({
    list,
    recipe: builtinRecipe(AUTO_MODELS, NO_MEASURED_RATES),
    cast: [
      { id: "a", name: "An", photos: 3 },
      { id: "b", name: "Ba", photos: 2 },
    ],
    products: PRODUCTS,
    placePhotos: 3,
    pace: PACE_OF_VIDEOS_MADE_BEFORE_PACES,
  });
  const job = newJob({
    sessionId: "s",
    seriesId: "r",
    scriptId: "x",
    title: "T",
    lines,
    useEnvironment: true,
    models: AUTO_MODELS,
    now: "2026-11-19T10:00:00.000Z",
  });
  return applyLivePlan({ ...job, status: "idle", productIds: ["p"] }, live);
}

function madeTheOldWay(job: VideoJob): VideoJob {
  const live = job.live as LiveDirection;
  const keyframes = live.plan.keyframes.map(({ products: _, ...k }) =>
    k.id === "tea" ? { ...k, kind: "plate" as const } : k,
  );
  const routes = live.plan.routes.map((r) =>
    r.keyframe === "tea" ? { ...r, route: "product" as const } : r,
  );
  return applyLivePlan(job, { ...live, plan: { ...live.plan, keyframes, routes } });
}

const oldJob = (named = false) => madeTheOldWay(plannedJob(named));

const productShots = (job: VideoJob) => job.shots.filter((s) => s.productId);

describe("swapName", () => {
  it("swaps every occurrence, any case, any spacing", () => {
    expect(swapName("Uống trà  hoa sen đi, Trà Hoa Sen!", OLD.name, NEW.name)).toBe(
      "Uống Trà Ô Long đi, Trà Ô Long!",
    );
  });
});

describe("followProduct", () => {
  it("stages again when the product is drawn in the plan's pictures", () => {
    expect(followProduct(plannedJob(), { lines: LINES, productIds: ["q"] }, product)).toEqual({
      kind: "replan",
      why: "drawn-in-pictures",
    });
  });

  it("points an older plan's product shots to the new product and keeps its pictures", () => {
    const job = oldJob();
    const result = followProduct(job, { lines: LINES, productIds: ["q"] }, product);
    expect(result.kind).toBe("patched");
    if (result.kind !== "patched") return;
    const next = result.job;
    expect(next.productIds).toEqual(["q"]);
    expect(productShots(next).map((s) => s.productId)).toEqual(["q"]);
    expect(next.plan?.shots.filter((s) => s.productId).map((s) => s.productId)).toEqual(["q"]);
    expect(next.live?.plan.shots.shots.filter((s) => s.productId)[0]?.productId).toBe("q");
    expect(next.live?.plan.keyframes).toEqual(job.live?.plan.keyframes);
    expect(next.live?.plan.routes).toEqual(job.live?.plan.routes);
    const plate = next.frames.find((f) => f.kind === "product");
    expect(plate).toMatchObject({ productId: "q", keyframe: "tea" });
    expect(next.frames.map((f) => f.id)).toEqual(job.frames.map((f) => f.id));
    expect(costPanel(next, NO_MEASURED_RATES)?.estimateUsd).toBe(
      costPanel(job, NO_MEASURED_RATES)?.estimateUsd,
    );
    expect(next.status).toBe("idle");
  });

  it("keeps the shots when a line only swapped the product's name", () => {
    const job = oldJob(true);
    const lines = structuredClone(job.lines);
    (lines[2] as ScriptLine).text = "Dạ cháu cảm ơn, Trà Ô Long ngon lắm ạ.";
    const result = followProduct(job, { lines, productIds: ["q"] }, product);
    expect(result.kind).toBe("patched");
    if (result.kind !== "patched") return;
    expect(result.job.lines[2]?.text).toBe("Dạ cháu cảm ơn, Trà Ô Long ngon lắm ạ.");
    expect(result.job.shots.map((s) => s.text)).toContain("Trà Ô Long ngon lắm ạ.");
    expect(result.job.shots).toHaveLength(job.shots.length);
  });

  it("names the new product in wishes written on the old name", () => {
    const job = {
      ...oldJob(true),
      direction: [{ words: "Trà Hoa Sen ngon lắm ạ.", want: "cười", at: "t" }],
    };
    const lines = structuredClone(job.lines);
    (lines[2] as ScriptLine).text = "Dạ cháu cảm ơn, Trà Ô Long ngon lắm ạ.";
    const result = followProduct(job, { lines, productIds: ["q"] }, product);
    expect(result.kind === "patched" && result.job.direction?.[0]?.words).toBe(
      "Trà Ô Long ngon lắm ạ.",
    );
  });

  it("stages again when other words changed", () => {
    const job = oldJob(true);
    const lines = structuredClone(job.lines);
    (lines[2] as ScriptLine).text = "Dạ cháu cảm ơn, trà Ô Long thơm quá ạ.";
    expect(followProduct(job, { lines, productIds: ["q"] }, product)).toEqual({
      kind: "replan",
      why: "lines",
    });
  });

  it("stages again when the product is removed", () => {
    expect(followProduct(oldJob(), { lines: LINES, productIds: [] }, product)).toEqual({
      kind: "replan",
      why: "no-product",
    });
  });

  it("stages again when the plan has no product shot to carry the new product", () => {
    const job = newJob({
      sessionId: "s",
      seriesId: "r",
      scriptId: "x",
      title: "T",
      lines: LINES,
      useEnvironment: false,
      models: AUTO_MODELS,
      now: "2026-11-19T10:00:00.000Z",
    });
    const planned = applyPlan(job, {
      source: "rules",
      seats: [],
      props: [],
      stateChanges: [],
      shots: LINES.map((l, i) => ({
        kind: "speaker" as const,
        characterId: l.characterId,
        framing: "medium_close" as const,
        line: i,
        text: l.text,
        visual: "",
        productId: null,
        why: "",
      })),
    });
    expect(followProduct(planned, { lines: LINES, productIds: ["q"] }, product)).toEqual({
      kind: "replan",
      why: "no-product-shot",
    });
  });

  it("follows a plan made without recorded products (older jobs) from its product shots", () => {
    const { productIds: _, ...job } = oldJob();
    const result = followProduct(job, { lines: LINES, productIds: ["q"] }, product);
    expect(result.kind).toBe("patched");
  });
});
