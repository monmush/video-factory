import { inChat } from "../agent/outside-policy";
import { budgetTools } from "./tools/budget";
import type { ToolHost } from "./tools/define";
import { noteTools } from "./tools/notes";
import { scriptBatchTools } from "./tools/script-batches";
import { scriptTools } from "./tools/scripts";
import { stagingTools } from "./tools/staging";
import { videoTools } from "./tools/videos";

export type { Tool, ToolHost } from "./tools/define";
export { recentFeedback } from "./tools/helpers";

export const TOOLS = [
  ...scriptTools,
  ...budgetTools,
  ...scriptBatchTools,
  ...stagingTools,
  ...videoTools,
  ...noteTools,
] as const;

export const CHAT_TOOLS = TOOLS.filter(inChat);

export const SILENT_TOOLS = new Set<string>(["offer_choices"]);

export const pendingLabel = (name: string) =>
  TOOLS.find((t) => t.name === name)?.pending || "Đang làm";

export async function runTool(
  name: string,
  args: unknown,
  host: ToolHost,
): Promise<{ text: string; isError: boolean }> {
  const def = CHAT_TOOLS.find((t) => t.name === name);
  if (!def) return { text: `Không có công cụ ${name}`, isError: true };
  try {
    return { text: await def.execute(args, host), isError: false };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}
