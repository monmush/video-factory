import type { ActivityEvent } from "../shared/activity";
import type { IpcChannel } from "../shared/ipc";

export const QUIET_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  "app:info",
  "data-copy:size",
  "activity:screen",
  "dev:profiles",
  "workspace:get",
  "board:get",
  "chat:info",
  "material:list",
  "voices:urls",
  "voices:default-take",
  "assets:estimate-clean",
  "usage:balances",
  "usage:media-balance",
  "usage:stats",
  "product-key:status",
  "ai:status",
  "ai:onboarded",
  "video:jobs",
  "video:paid-work",
  "video:making",
  "video:save-folder",
]);

const NOT_WORK: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  "session:delete",
  "video:save",
  "video:save-many",
  "video:pick",
  "video:tempo",
  "video:tempo-picked",
  "video:save-folder",
  "video:choose-save-folder",
  "chat:stop",
  "video:stop",
  "video:stop-all",
  "video:stage-stop",
]);

const NOT_WORK_TOOLS: ReadonlySet<string> = new Set<string>(["stop_video"]);

export const toolIsWork = (tool: { name: string; readOnly?: true }) =>
  !tool.readOnly && !NOT_WORK_TOOLS.has(tool.name);

const SESSION_ID_FIRST: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  "session:approve",
  "chat:pick-files",
]);

const stringField = (value: unknown, field: string): string | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const found = (value as Record<string, unknown>)[field];
  return typeof found === "string" ? found : null;
};

const hasField = (value: unknown, field: string) =>
  Boolean(value) && typeof value === "object" && field in (value as object);

export function sessionWorkedOn(channel: IpcChannel, args: readonly unknown[]): string | null {
  if (QUIET_CHANNELS.has(channel) || NOT_WORK.has(channel)) return null;
  const [first] = args;
  if (channel === "session:update") {
    return hasField(first, "archived") || hasField(first, "done") ? null : stringField(first, "id");
  }
  if (SESSION_ID_FIRST.has(channel)) return typeof first === "string" ? first : null;
  return stringField(first, "sessionId");
}

const ID_FIELDS = ["sessionId", "scriptId", "seriesId"] as const;

function idsOf(first: unknown): Partial<Record<(typeof ID_FIELDS)[number], string>> {
  if (!first || typeof first !== "object" || Array.isArray(first)) return {};
  const fields = first as Record<string, unknown>;
  return Object.fromEntries(
    ID_FIELDS.flatMap((field) =>
      typeof fields[field] === "string" ? [[field, fields[field]]] : [],
    ),
  );
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function actionEvent(
  channel: IpcChannel,
  args: readonly unknown[],
  ms: number,
  failure: { error: unknown } | null,
): ActivityEvent {
  return {
    name: "action",
    channel,
    ms,
    ok: failure === null,
    ...(failure ? { error: messageOf(failure.error) } : {}),
    ...idsOf(args[0]),
  };
}
