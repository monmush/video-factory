import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MODELS } from "../shared/image-models";
import type { AngleModel } from "../shared/ipc";
import { stagingDir } from "./media";
import { getKey } from "./providers";

export { DEFAULT_IMAGE_MODEL, type ImageShape, MODELS } from "../shared/image-models";

export async function estimateAngles(model: AngleModel, count: number): Promise<{ cost: number }> {
  const { endpoint, fallbackUsd } = MODELS[model];
  const key = await getKey();
  if (!key || count <= 0) return { cost: fallbackUsd * Math.max(count, 0) };
  try {
    const res = await fetch("https://api.fal.ai/v1/models/pricing/estimate", {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        estimate_type: "historical_api_price",
        endpoints: { [endpoint]: { call_quantity: count } },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json()) as { total_cost?: number };
    return { cost: typeof data.total_cost === "number" ? data.total_cost : fallbackUsd * count };
  } catch {
    return { cost: fallbackUsd * count };
  }
}

export async function historicalAverageImageCost(model: AngleModel): Promise<number> {
  return (await estimateAngles(model, 1)).cost;
}

export async function stageFromUrl(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    throw Object.assign(new Error(`Không tải được ảnh (${res.status})`), { status: res.status });
  }
  const file = `${randomUUID()}.png`;
  await writeFile(join(stagingDir(), file), Buffer.from(await res.arrayBuffer()));
  return file;
}
