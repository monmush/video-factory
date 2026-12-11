import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Zippable } from "fflate";
import type { ActivityRecord } from "../shared/activity";
import { latestBalanceCheck } from "../shared/balance-check";
import { type CurrentVideos, costReport, toCsv, type UsageLine } from "../shared/cost-report";
import type { Workspace } from "../shared/ipc";
import { parseLines } from "../shared/request-reconcile";
import { type UsageData, usageData } from "../shared/usage-stats";
import { ACTIVITY_EVENTS_FILE } from "./activity";
import { getBoard } from "./board";
import { listMaterial } from "./material";
import { jobsFor } from "./video/runner";
import { dateStamp, jsonBytes, writeZipUnderFreeName, zipped } from "./zip-file";

const USAGE = "usage.jsonl";

async function currentVideos(
  workspace: Pick<Workspace, "series" | "sessions">,
): Promise<CurrentVideos> {
  const sessionIds = workspace.sessions.map((s) => s.id);
  const [jobs, boards, material] = await Promise.all([
    Promise.all(sessionIds.map(jobsFor)),
    Promise.all(sessionIds.map((id) => getBoard(id).catch(() => null))),
    Promise.all(workspace.series.map((s) => listMaterial(s.id).catch(() => []))),
  ]);
  return {
    jobs: jobs.flat(),
    material: material.flat(),
    scripts: boards.flatMap((board, at) =>
      (board?.scripts ?? []).map((script) => ({
        sessionId: sessionIds[at] as string,
        scriptId: script.id,
        title: script.title,
      })),
    ),
  };
}

async function readReport(dataDir: string, workspace: Pick<Workspace, "series" | "sessions">) {
  const read = (path: string) => readFile(join(dataDir, path), "utf8").catch(() => "");
  const [events, usage, current] = await Promise.all([
    read(ACTIVITY_EVENTS_FILE),
    read(USAGE),
    currentVideos(workspace),
  ]);
  const records = parseLines<ActivityRecord>(events);
  const report = costReport(parseLines<UsageLine>(usage), records, workspace, current);
  return { events, usage, report, records };
}

export async function readUsageData(
  dataDir: string,
  workspace: Pick<Workspace, "series" | "sessions">,
): Promise<UsageData> {
  const { report, records } = await readReport(dataDir, workspace);
  return usageData(report, latestBalanceCheck(records));
}

export async function writeActivityExport(input: {
  dataDir: string;
  destination: string;
  about: Record<string, unknown>;
  workspace: Pick<Workspace, "series" | "sessions">;
}): Promise<string> {
  const now = new Date();
  const { events, usage, report } = await readReport(input.dataDir, input.workspace);
  const encode = (text: string) => new TextEncoder().encode(text);
  const files: Zippable = {
    [ACTIVITY_EVENTS_FILE]: encode(events),
    [USAGE]: encode(usage),
    "about.json": jsonBytes({ createdAt: now.toISOString(), ...input.about }),
    "costs/calls.csv": encode(toCsv(report.calls)),
    "costs/videos.csv": encode(toCsv(report.videos)),
    "costs/batches.csv": encode(toCsv(report.batches)),
    "costs/series.csv": encode(toCsv(report.series)),
  };
  return writeZipUnderFreeName(
    input.destination,
    `du-lieu-su-dung-${dateStamp(now)}`,
    await zipped(files),
  );
}
