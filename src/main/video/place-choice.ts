import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isSpeakerUnseen } from "../../shared/formats";
import { freeHandle, toHandle } from "../../shared/handle";
import type { Asset, Script, Series } from "../../shared/ipc";
import { type PlaceChoice, readPlaceChoice } from "../../shared/place-choice";
import { seriesPlaces } from "../../shared/series-place";
import type { VideoJob } from "../../shared/video-job";
import { createAsset } from "../assets";
import { getBoard } from "../board";
import { changeSeries, getWorkspace } from "../store";
import { askText, parseJsonObject, textAiMode } from "../text-ai";
import { seriesDirectionSlot } from "./shot-list-prompt";

const SYSTEM =
  "You are a film director for short vertical videos. Answer with one JSON object and nothing else.";

const PROMPT_FILE = "place-choice-prompt.md";
const ANSWER_FILE = "place-choice-answer.json";
const FALLBACK_HANDLE = "boi-canh";
const FIXTURE_DESCRIPTION =
  "Một căn phòng nhỏ, tường sáng màu, bàn gỗ, ánh sáng tự nhiên buổi sáng.";

const chains = new Map<string, Promise<unknown>>();

function oneAtATimeIn<T>(seriesId: string, work: () => Promise<T>): Promise<T> {
  const next = (chains.get(seriesId) ?? Promise.resolve()).then(work, work);
  chains.set(
    seriesId,
    next.catch(() => undefined),
  );
  return next;
}

const listed = (place: Asset, i: number, referenceId: string) =>
  `${i + 1}. ${place.name}: ${place.description.trim() || "(no description)"}${
    place.id === referenceId ? " (reference: sets the look and world of the series)" : ""
  }`;

function placePrompt(
  script: Pick<Script, "title" | "lines" | "staging">,
  series: Series | undefined,
  pool: readonly Asset[],
  referenceId: string,
): string {
  const unseen = isSpeakerUnseen(series?.format);
  const dialogue = script.lines
    .filter((l) => l.text.trim())
    .map((l, i) => `${i + 1}. ${unseen ? "Narrator" : l.speaker}: ${l.text.trim()}`)
    .join("\n");
  return [
    "Choose where this short video takes place.",
    `Script title: ${script.title}`,
    `Dialogue:\n${dialogue}`,
    `Staging note: ${script.staging?.trim() || "none"}`,
    `Series direction:\n${seriesDirectionSlot(series)}`,
    unseen
      ? "Format: a narrator speaks over the pictures; no person is on screen."
      : "Format: the speakers are on screen.",
    `Places of this series:\n${pool.map((p, i) => listed(p, i, referenceId)).join("\n")}`,
    [
      "Where does this script's story naturally happen?",
      "Reuse a listed place whenever it fits.",
      "Only when none fits, invent one place in the same world, region, era and visual style as the reference place.",
    ].join(" "),
    [
      'Answer {"place": "<exact listed name>"} to reuse a listed place, or',
      '{"new": {"name": "<short Vietnamese name>", "description": "<Vietnamese description of the empty place: architecture, furniture, materials, light, time of day; no people, no packaged goods, no lettering>"}}.',
    ].join(" "),
  ].join("\n\n");
}

function fixtureChoice(script: Pick<Script, "title">, referenceId: string): PlaceChoice {
  if (process.env.HYAN_FIXTURE_NEW_PLACE !== "1") return { kind: "listed", id: referenceId };
  return { kind: "new", name: `${script.title} – bối cảnh`, description: FIXTURE_DESCRIPTION };
}

async function askedChoice(
  job: VideoJob,
  dir: string,
  script: Pick<Script, "title" | "lines" | "staging">,
  series: Series | undefined,
  pool: readonly Asset[],
  referenceId: string,
): Promise<PlaceChoice> {
  if (textAiMode() === "fixture") return fixtureChoice(script, referenceId);
  const prompt = placePrompt(script, series, pool, referenceId);
  await writeFile(join(dir, PROMPT_FILE), prompt, "utf8");
  const text = await askText({
    system: SYSTEM,
    prompt,
    purpose: "video-place",
    sessionId: job.sessionId,
    temperature: 0.4,
  });
  await writeFile(join(dir, ANSWER_FILE), text, "utf8");
  return readPlaceChoice(parseJsonObject<unknown>(text), pool, referenceId);
}

async function invented(seriesId: string, name: string, description: string): Promise<string> {
  const ws = await getWorkspace();
  const handle = freeHandle(
    toHandle(name) || FALLBACK_HANDLE,
    new Set(ws.assets.map((a) => a.handle)),
  );
  const place = await createAsset({ kind: "environment", name, handle, description, images: [] });
  await changeSeries(seriesId, (current) => ({
    environmentIds: [...current.environmentIds, place.id],
  }));
  console.log(`[video] invented the place “${name}” for series ${seriesId}`);
  return place.id;
}

async function choose(job: VideoJob, dir: string): Promise<string | null> {
  const ws = await getWorkspace();
  const series = ws.series.find((s) => s.id === job.seriesId);
  const { reference, pool } = seriesPlaces(series, ws.assets);
  if (!reference) return null;
  try {
    const script = (await getBoard(job.sessionId)).scripts.find((s) => s.id === job.scriptId);
    const places = (pool ?? [reference])
      .map((id) => ws.assets.find((a) => a.id === id))
      .filter((a): a is Asset => Boolean(a));
    const choice = script
      ? await askedChoice(job, dir, script, series, places, reference)
      : { kind: "listed" as const, id: reference };
    return choice.kind === "listed"
      ? choice.id
      : await invented(job.seriesId, choice.name, choice.description);
  } catch (error) {
    console.warn(`[video] ${job.scriptId}: place choice fell back to the reference place:`, error);
    return reference;
  }
}

export const choosePlace = (job: VideoJob, dir: string): Promise<string | null> =>
  oneAtATimeIn(job.seriesId, () => choose(job, dir));
