import { readFileSync } from "node:fs";
import type { ChatEffort, TextProvider, ThemePreference } from "../shared/ipc";
import { DEFAULT_DAILY_LIMIT_USD } from "./agent/spend-limit";
import { devFeatures } from "./dev";
import { dataFile, writeJsonAtomic } from "./paths";
import { providerMode } from "./providers";

interface Settings {
  theme: ThemePreference;
  textProvider: TextProvider;
  chatModel: string;
  chatEffort: ChatEffort | null;
  onboarded: boolean;
  saveFolder: string | null;
  agentDailyLimitUsd: number;
  starterCharactersAdded: boolean;
  starterPlacesAdded: boolean;
}

const FILE = "settings.json";
const textProviderUntilChosen = (): TextProvider =>
  providerMode() === "live" ? "claude-code" : "fal";

const defaultSettings = (): Settings => ({
  theme: "system",
  textProvider: textProviderUntilChosen(),
  chatModel: "opus",
  chatEffort: "medium",
  onboarded: false,
  saveFolder: null,
  agentDailyLimitUsd: DEFAULT_DAILY_LIMIT_USD,
  starterCharactersAdded: false,
  starterPlacesAdded: false,
});

function storedSettings(): Settings {
  try {
    return { ...defaultSettings(), ...JSON.parse(readFileSync(dataFile(FILE), "utf8")) };
  } catch {
    return { ...defaultSettings() };
  }
}

const paidTextIsOffered = devFeatures;

export function readSettings(): Settings {
  const stored = storedSettings();
  return paidTextIsOffered() ? stored : { ...stored, textProvider: "claude-code" };
}

let writes: Promise<void> = Promise.resolve();

export function writeSettings(patch: Partial<Settings>): Promise<void> {
  const write = () => writeJsonAtomic(dataFile(FILE), { ...storedSettings(), ...patch });
  const next = writes.then(write, write);
  writes = next.catch(() => undefined);
  return next;
}
