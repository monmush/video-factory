import type { BookendChanges, SeriesBookends, StagedBookend } from "./bookends";
import type { BudgetPrices, BudgetSaved, SeriesBudget } from "./cost/budget";
import type { BatchBudget } from "./cost/budget-batch";
import type { ClipRates } from "./cost/clip-rates";
import type { AvailableFormatKind } from "./formats";
import type { VideoOrder } from "./make-order";
import type { MaterialItem } from "./material";
import type { ModelKind, SeriesModels } from "./models";
import type { Note } from "./notes";
import type { PaidWork } from "./paid-work";
import type { MadeByPictureModelId, PictureModelId, PictureShape } from "./picture-models";
import type { PictureChange, PictureKind } from "./picture-prompt";
import type { ProductChoice, ProductMix } from "./product-mix";
import type { GuideEdit, SeriesGuide } from "./series-guide";
import type { StarterKind } from "./starters";
import type { UsageData } from "./usage-stats";
import type { FixChange } from "./video-fix";
import type { StepAverages, VideoJob } from "./video-job";
import type { VideoModelId } from "./video-models";
import type { VoiceModelId } from "./voice-models";

export type ClaudeTerminalAction = "install" | "login" | "switch";

export type ThemePreference = "light" | "dark" | "system";

export interface Series {
  id: string;
  name: string;
  guidance: string;
  format?: AvailableFormatKind;
  guide?: SeriesGuide;
  characterIds: string[];
  productIds: string[];
  environmentIds: string[];
  models?: SeriesModels;
  budget?: SeriesBudget;
  reuseMaterial?: boolean;
  inventPlaces?: boolean;
  bookends?: SeriesBookends;
  productChoice?: ProductChoice;
  pinnedAt?: string;
  notes?: Note[];
  createdAt: string;
  updatedAt: string;
}

export interface SessionSettings {
  productMix?: ProductMix;
  subtitles?: false;
  autoFixPictures?: true;
}

export interface Session {
  id: string;
  seriesId: string;
  name: string;
  request?: string;
  approvedAt: string | null;
  committedScriptIds?: string[];
  pinnedAt?: string;
  archivedAt?: string;
  doneAt?: string;
  settings?: SessionSettings;
  lastWorkedAt?: string;
  order?: VideoOrder;
  createdAt: string;
  updatedAt: string;
}

export interface ShortenReport {
  shortened: string[];
  notShortened: string[];
  newVersions: { sourceId: string; versionId: string }[];
}

export interface FitReport extends ShortenReport {
  restaged: string[];
}

export interface OrderQuote {
  scriptIds: string[];
  maxUsd: number;
  exact: boolean;
  overBudget: number;
}

export interface ScriptLine {
  characterId: string | null;
  speaker: string;
  text: string;
}

export type ScriptBrief = (
  | {
      kind: "topic";
      direction?: string;
      productId?: string | null;
    }
  | { kind: "variant"; sourceId: string; direction?: string }
  | { kind: "copy"; sourceId: string }
) & {
  targetSec?: number;
};

export interface Script {
  id: string;
  number?: number;
  title: string;
  hook: string;
  lines: ScriptLine[];
  productIds: string[];
  staging: string;
  status: "writing" | "ready" | "failed";
  brief: ScriptBrief;
  mark: "new" | "edited" | null;
  pinned: boolean;
  deletedAt: string | null;
  versionOf?: string;
  version?: number;
  changing?: "product" | "length";
  notShortened?: true;
  changeUndo?:
    | { copy: true }
    | {
        copy?: false;
        productIds: string[];
        lines: ScriptLine[];
        staging: string;
        title?: string;
        hook?: string;
        brief?: ScriptBrief;
      };
  createdAt: string;
  updatedAt: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  kind: "image" | "pdf" | "text";
  bytes: number;
}

export const MAX_CHAT_ATTACHMENTS = 10;

export type ChatPart =
  | { type: "text"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      label: string;
      status: "running" | "done" | "error";
    }
  | {
      type: "choices";
      id: string;
      question: string;
      options: string[];
      chosen?: string;
    }
  | {
      type: "fix";
      id: string;
      scriptId: string;
      summary: string;
      changes: FixChange[];
      priceUsd: number;
      shots: number;
      stills: number;
      scenes?: number[];
      rev: number;
      applied?: boolean;
    };

export interface ChatError {
  kind: "not-installed" | "signed-out" | "usage-limit" | "provider";
  message: string;
  resetsAt?: string;
}

export type TurnChange =
  | { kind: "series-product"; seriesId: string; productId: string }
  | { kind: "note-added"; seriesId: string | null; note: Note }
  | { kind: "note-removed"; seriesId: string | null; note: Note; index: number }
  | { kind: "guide"; seriesId: string; field: string; before: unknown; after: unknown }
  | { kind: "product-mix"; sessionId: string; before: unknown; after: unknown }
  | { kind: "direction"; sessionId: string; scriptId: string; before: unknown; after: unknown };

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  refs?: string[];
  attachments?: ChatAttachment[];
  queued?: boolean;
  unsent?: boolean;
  parts?: ChatPart[];
  pending?: boolean;
  outcome?: "done" | "stopped" | "failed";
  error?: ChatError;
  undo?: { before: Script[]; added?: string[]; changes?: TurnChange[]; undone: boolean };
  model?: string;
  at: string;
}

export type ChatEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ChatModelChoice {
  model: string;
  effort: ChatEffort | null;
}

export const HIDDEN_CHAT_MODELS = ["default", "fable"];

const DEFAULT_CHAT_CHOICE: ChatModelChoice = { model: "opus", effort: "medium" };

export function resolveChoice(choice?: Partial<ChatModelChoice> | null): {
  model: string;
  effort: ChatEffort;
} {
  return {
    model:
      choice?.model && !HIDDEN_CHAT_MODELS.includes(choice.model)
        ? choice.model
        : DEFAULT_CHAT_CHOICE.model,
    effort: choice?.effort ?? (DEFAULT_CHAT_CHOICE.effort as ChatEffort),
  };
}

export interface ChatModelOption {
  value: string;
  label: string;
  efforts: ChatEffort[];
}

export interface ChatInfo {
  mode: "agent" | "fixture" | "pipeline";
  problem: "not-installed" | "signed-out" | null;
  models: ChatModelOption[];
  choice: ChatModelChoice;
}

export interface ChatLive {
  messageId: string;
  text: string;
  writingIds: string[];
}

export interface Board {
  version: 1;
  scripts: Script[];
  messages: ChatMessage[];
  agent?: { sessionId: string; started: boolean } & ChatModelChoice;
  handEdited?: string[];
}

export type AssetKind = "character" | "product" | "environment";

export const SERIES_ASSET_FIELD = {
  character: "characterIds",
  product: "productIds",
  environment: "environmentIds",
} as const satisfies Record<AssetKind, keyof Series>;

export interface AssetImage {
  id: string;
  file: string;
  origin?: ImageOrigin;
  angle?: AngleId;
  cutout?: { file: string; usable: boolean };
  placeCheck?: PlaceFinding;
  original?: {
    file: string;
    origin?: ImageOrigin;
    placeCheck?: PlaceFinding;
    made?: PictureMade;
  };
  made?: PictureMade;
}

export interface ProductSizeNote {
  text: string | null;
  photos: string;
}

export interface PlaceFinding {
  people: boolean;
  packaging: string | null;
  checkedAt: string;
  rule?: number;
  accepted?: boolean;
}

export type ImageOrigin = "upload" | "ai";

export type AngleId = CoreAngle | "other";
export type CoreAngle = "closeup" | "three-quarter" | "full-body";
export const CORE_ANGLES: CoreAngle[] = ["closeup", "three-quarter", "full-body"];

export const MAX_CHARACTER_IMAGES = 4;

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  handle: string;
  description: string;
  images: AssetImage[];
  contains?: string[];
  sizeNote?: ProductSizeNote;
  voice?: string;
  voiceSample?: string;
  voiceTakes?: VoiceTake[];
  createdAt: string;
  updatedAt: string;
}

export interface SeriesInput {
  name: string;
  guidance: string;
  format?: AvailableFormatKind;
  characterIds: string[];
  productIds: string[];
  environmentIds: string[];
  models?: SeriesModels;
  reuseMaterial?: boolean;
  inventPlaces?: boolean;
}

export type SeriesUpdate = {
  id: string;
  pinned?: boolean;
  guide?: GuideEdit;
  bookends?: BookendChanges;
  productChoice?: ProductChoice | null;
} & Partial<Omit<SeriesInput, "format">>;

export interface Workspace {
  version: 1;
  series: Series[];
  sessions: Session[];
  assets: Asset[];
  notes?: Note[];
}

export interface StagedImage {
  id: string;
  url: string;
}

export type ImageRef =
  | {
      source: "staged";
      id: string;
      origin?: ImageOrigin;
      angle?: AngleId;
      cleanOf?: ImageRef;
      made?: PictureMade;
    }
  | {
      source: "asset";
      assetId: string;
      id: string;
      angle?: AngleId;
      restore?: boolean;
    };

export interface AssetInput {
  kind: AssetKind;
  name: string;
  handle: string;
  description: string;
  images: ImageRef[];
  contains?: string[];
  voice?: string;
  voiceSample?: string | null;
  voiceTakes?: VoiceTake[];
}

export interface VoiceSuggestion {
  label: string;
  text: string;
}

export interface GroupedProduct {
  name: string;
  description: string;
  images: number[];
  contains: number[];
  note?: string;
}

export interface ProductGroupingResult {
  products: GroupedProduct[];
  skipped: { image: number; reason: string }[];
  source: "fixture" | "fal" | "claude-code";
  cost: number | null;
}

export interface BatchProductItem {
  input: AssetInput;
  containsIndexes: number[];
}

export const MAX_IMPORT_PHOTOS = 20;

export type TextProvider = "fal" | "claude-code";

export interface ClaudeCodeStatus {
  installed: boolean;
  version: string | null;
  loggedIn: boolean;
  plan: string | null;
  account: string | null;
}

export interface AgentSpending {
  limitUsd: number;
  spentUsd: number;
  unreadable: boolean;
}

export interface AiStatus {
  textProvider: TextProvider;
  claudeCode: ClaudeCodeStatus;
}

export interface DescribeResult {
  description: string;
  source: "fixture" | "fal" | "claude-code";
  cost: number | null;
}

export interface UsageEntry {
  at: string;
  provider: "fal" | "claude-code" | "elevenlabs";
  purpose: string;
  model?: string;
  cost?: number | null;
  notionalCostUsd?: number | null;
}

export interface ClaudeLimitWindow {
  utilization: number;
  resetsAt: string;
}

export interface ClaudeLimits {
  session: ClaudeLimitWindow | null;
  weekly: ClaudeLimitWindow | null;
  capturedAt: string;
}

export type BalanceResult<T> =
  | ({ status: "ok" } & T)
  | { status: "no-key" }
  | { status: "no-permission" }
  | { status: "error"; message: string };

export type MediaBalance = BalanceResult<{ balance: number; currency: string }>;

export interface Balances {
  media: MediaBalance;
  claude: ClaudeLimits | null;
}

export interface VoiceSampleAsk {
  text: string;
  name: string;
  description: string;
}

export interface VoiceMakeAsk extends VoiceSampleAsk {
  model: VoiceModelId | null;
  spoken: string;
  variant: number;
}

export interface VoiceTake {
  file: string;
  source: "made" | "upload";
  model?: VoiceModelId;
  preset?: string;
  variant?: number;
  text?: string;
  spoken?: string;
  costUsd?: number | null;
  costBilled?: boolean;
  at: string;
}

export interface PictureMade {
  model: MadeByPictureModelId;
  shape: PictureShape;
  costUsd?: number | null;
  costBilled?: boolean;
  at: string;
}

export interface PictureAsk {
  kind: PictureKind;
  text: string;
  name: string;
  model: PictureModelId | null;
  shape: PictureShape;
  change: PictureChange | null;
  reference?: ImageRef;
}

export interface MadePicture {
  made: PictureMade;
  image: StagedImage;
}

export interface PlayableTake {
  take: VoiceTake;
  url: string;
}

export const mediaUrl = {
  asset: (assetId: string, file: string) => `hyan-media://asset/${assetId}/${file}`,
  chat: (sessionId: string, file: string) => `hyan-media://chat/${sessionId}/${file}`,
  staged: (file: string) => `hyan-media://staging/${file}`,
  material: (seriesId: string, file: string) => `hyan-media://material/${seriesId}/${file}`,
  bookend: (seriesId: string, file: string) => `hyan-media://bookend/${seriesId}/${file}`,
  voice: (file: string, version: number) => `hyan-media://voice/${file}?v=${version}`,
  video: (sessionId: string, scriptId: string, file: string) =>
    `hyan-media://video/${sessionId}/${scriptId}/${file}`,
};

export interface VideoJobs {
  jobs: VideoJob[];
  averages: StepAverages;
  clipRates: ClipRates;
}

export type ProviderMode = "fixture" | "live";

export type ProductKeySource = "env" | "stored";

export interface ProductKeyStatus {
  mode: ProviderMode;
  present: boolean;
  source: ProductKeySource | null;
  tail: string | null;
  canStore: boolean;
}

export type ProductKeySaveResult =
  | { ok: true; status: ProductKeyStatus }
  | { ok: false; error: string };

export interface AppInfo {
  version: string;
  platform: NodeJS.Platform;
  isPackaged: boolean;
  devFeatures: boolean;
  dataDir: string;
}

export interface DevProfile {
  id: string;
  name: string;
  active: boolean;
  isDefault: boolean;
}

export interface DevProfiles {
  fixed: boolean;
  profiles: DevProfile[];
}

export type VideosBeingMade = Record<string, number>;

export interface StorageUsage {
  videos: number;
  material: number;
  library: number;
  free: number | null;
}

export type ImportOutcome =
  | { kind: "setup"; series: number; assets: number; skipped: number }
  | { kind: "data-copy" };

export interface DataCopyProgress {
  action: "export" | "open";
  percent: number;
}

export interface IpcContract {
  "app:info": { args: []; result: AppInfo };
  "app:open-data-dir": { args: []; result: null };
  "storage:usage": { args: []; result: StorageUsage };
  "app:problem-report": { args: []; result: { file: string } };
  "agent:connect-claude": { args: []; result: null };
  "agent:spending": { args: []; result: AgentSpending };
  "agent:set-daily-limit": { args: [limitUsd: number]; result: AgentSpending };
  "agent:start-spending-over": { args: []; result: AgentSpending };
  "setup:export": { args: []; result: { file: string } };
  "setup:import": { args: []; result: ImportOutcome | null };
  "starters:add": {
    args: [input: { force: boolean; kind?: StarterKind }];
    result: string[];
  };
  "data-copy:size": { args: []; result: { files: number; bytes: number } };
  "data-copy:export": { args: []; result: { file: string } };
  "app:activity-export": { args: []; result: { file: string } };
  "activity:screen": {
    args: [input: { route: string; params: Record<string, string> }];
    result: null;
  };
  "dev:profiles": { args: []; result: DevProfiles | null };
  "dev:create-profile": { args: [name: string]; result: DevProfiles | null };
  "dev:switch-profile": { args: [id: string]; result: null };
  "dev:delete-profile": { args: [id: string]; result: DevProfiles | null };
  "theme:set": { args: [preference: ThemePreference]; result: null };
  "workspace:get": { args: []; result: Workspace };
  "series:create": {
    args: [input: SeriesInput & { budget?: { usd: number }; seconds?: number }];
    result: Series;
  };
  "series:update": {
    args: [input: SeriesUpdate];
    result: Series;
  };
  "series:answer-guide": {
    args: [input: { id: string; questionId: string; option: number | null }];
    result: Series;
  };
  "series:draft-guide": { args: [id: string]; result: Series };
  "series:delete": { args: [id: string]; result: null };
  "series:budget-prices": { args: [seriesId: string]; result: BudgetPrices };
  "series:new-budget-prices": { args: [format: AvailableFormatKind | null]; result: BudgetPrices };
  "series:set-budget": {
    args: [input: { seriesId: string; usd: number | null; seconds?: number }];
    result: BudgetSaved;
  };
  "series:pick-bookend": { args: []; result: StagedBookend | null };
  "notes:update": { args: [input: { id: string; text: string }]; result: null };
  "notes:remove": { args: [id: string]; result: null };
  "session:create": {
    args: [input: { seriesId: string; request?: string }];
    result: Session;
  };
  "session:update": {
    args: [
      input: {
        id: string;
        name?: string;
        pinned?: boolean;
        done?: boolean;
        archived?: boolean;
        settings?: { [K in keyof SessionSettings]?: SessionSettings[K] | null };
      },
    ];
    result: Session;
  };
  "session:delete": { args: [id: string]; result: null };
  "session:approve": { args: [sessionId: string, scriptIds?: string[]]; result: Session };
  "board:get": { args: [sessionId: string]; result: Board };
  "chat:send": {
    args: [
      input: {
        sessionId: string;
        text: string;
        refs: string[];
        attachments: ChatAttachment[];
      },
    ];
    result: null;
  };
  "chat:stop": { args: [sessionId: string]; result: null };
  "chat:discard": { args: [input: { sessionId: string; messageId: string }]; result: null };
  "chat:resend": { args: [input: { sessionId: string; messageId: string }]; result: null };
  "chat:choose": {
    args: [input: { sessionId: string; messageId: string; partId: string; option: string }];
    result: null;
  };
  "chat:apply-fix": {
    args: [input: { sessionId: string; messageId: string; partId: string }];
    result: null;
  };
  "chat:stage-files": {
    args: [
      input: { sessionId: string; files: { name: string; path?: string; data?: Uint8Array }[] },
    ];
    result: ChatAttachment[];
  };
  "chat:pick-files": { args: [sessionId: string]; result: ChatAttachment[] };
  "chat:info": { args: [input: { refresh?: boolean }]; result: ChatInfo };
  "chat:set-model": {
    args: [input: { sessionId: string; choice: ChatModelChoice }];
    result: null;
  };
  "ai:open-terminal": { args: [action: ClaudeTerminalAction]; result: null };
  "board:variant": {
    args: [input: { sessionId: string; scriptId: string; direction?: string }];
    result: string;
  };
  "board:retry": { args: [input: { sessionId: string; scriptId: string }]; result: null };
  "board:copy": { args: [input: { sessionId: string; scriptId: string }]; result: string };
  "board:duplicate": {
    args: [input: { sessionId: string; scriptIds: string[] }];
    result: string[];
  };
  "board:delete": { args: [input: { sessionId: string; ids: string[] }]; result: null };
  "board:restore": { args: [input: { sessionId: string; ids: string[] }]; result: null };
  "board:pin": {
    args: [input: { sessionId: string; scriptId: string; pinned: boolean }];
    result: null;
  };
  "board:link-speaker": {
    args: [input: { sessionId: string; speaker: string; characterId: string }];
    result: null;
  };
  "board:undo": { args: [input: { sessionId: string; messageId: string }]; result: null };
  "board:set-product": {
    args: [input: { sessionId: string; scriptId: string; productId: string | null }];
    result: { scriptId: string } | null;
  };
  "board:undo-change": { args: [input: { sessionId: string; scriptId: string }]; result: null };
  "board:edit-line": {
    args: [
      input: { sessionId: string; scriptId: string; index: number; was: string; text: string },
    ];
    result: { scriptId: string; copied: boolean } | null;
  };
  "board:remove-line": {
    args: [input: { sessionId: string; scriptId: string; index: number; was: string }];
    result: { scriptId: string; copied: boolean };
  };
  "assets:pick-images": { args: []; result: StagedImage[] };
  "assets:stage-paths": { args: [paths: string[]]; result: StagedImage[] };
  "assets:create": { args: [input: AssetInput]; result: Asset };
  "assets:update": { args: [id: string, input: AssetInput]; result: Asset };
  "assets:delete": { args: [id: string]; result: null };
  "assets:describe": {
    args: [input: { kind: AssetKind; name: string; text?: string; images: ImageRef[] }];
    result: DescribeResult;
  };
  "products:group": {
    args: [input: { stagedIds: string[] }];
    result: ProductGroupingResult;
  };
  "assets:create-batch": { args: [items: BatchProductItem[]]; result: Asset[] };
  "assets:check-place": { args: [input: { images: ImageRef[] }]; result: (PlaceFinding | null)[] };
  "assets:estimate-clean": { args: []; result: { cost: number } };
  "assets:accept-place-finding": {
    args: [input: { assetId: string; imageIds: string[]; accepted: boolean }];
    result: null;
  };
  "assets:clean-place-photo": {
    args: [input: { image: ImageRef; finding: PlaceFinding }];
    result: {
      image: StagedImage;
      finding: PlaceFinding | null;
      source: "fixture" | "fal";
      cost: number | null;
    };
  };
  "voices:suggest": {
    args: [input: { name: string; description: string }];
    result: VoiceSuggestion[];
  };
  "voices:urls": { args: [files: string[]]; result: Record<string, string | null> };
  "voices:default-take": { args: [voice: VoiceSampleAsk]; result: VoiceTake | null };
  "voices:make": { args: [voice: VoiceMakeAsk]; result: PlayableTake };
  "voices:pick-upload": { args: []; result: PlayableTake | null };
  "pictures:make": { args: [ask: PictureAsk]; result: MadePicture };
  "material:list": { args: [seriesId: string]; result: MaterialItem[] };
  "material:set-reusable": {
    args: [input: { seriesId: string; itemId: string; reusable: boolean }];
    result: null;
  };
  "material:remove": { args: [input: { seriesId: string; itemId: string }]; result: null };
  "material:add-to-character": {
    args: [input: { seriesId: string; itemId: string }];
    result: Asset;
  };
  "usage:balances": { args: []; result: Balances };
  "usage:media-balance": { args: []; result: MediaBalance };
  "usage:stats": { args: []; result: UsageData };
  "product-key:status": { args: []; result: ProductKeyStatus };
  "product-key:save": { args: [key: string]; result: ProductKeySaveResult };
  "ai:status": { args: []; result: AiStatus };
  "ai:set-text-provider": { args: [provider: TextProvider]; result: AiStatus };
  "ai:install-claude": { args: []; result: ClaudeCodeStatus };
  "ai:onboarded": { args: []; result: boolean };
  "ai:finish-onboarding": { args: [input: { useClaude: boolean }]; result: null };
  "video:jobs": { args: [sessionId: string]; result: VideoJobs };
  "video:clip-rates": { args: []; result: ClipRates };
  "video:paid-work": { args: [sessionIds: string[]]; result: PaidWork };
  "video:making": { args: []; result: VideosBeingMade };
  "video:start": { args: [input: { sessionId: string; scriptId: string }]; result: null };
  "video:stage": {
    args: [input: { sessionId: string; scriptIds: string[]; again?: boolean }];
    result: null;
  };
  "video:stage-stop": { args: [input: { sessionId: string; scriptId: string }]; result: null };
  "video:direct": {
    args: [
      input: { sessionId: string; scriptId: string; words?: string; want: string; at?: string },
    ];
    result: null;
  };
  "video:make-all": { args: [input: { sessionId: string; scriptIds: string[] }]; result: null };
  "video:order-price": {
    args: [input: { sessionId: string; scriptIds: string[] }];
    result: OrderQuote;
  };
  "video:order": {
    args: [input: { sessionId: string; scriptIds: string[]; shownMaxUsd: number }];
    result: null;
  };
  "video:stop": { args: [input: { sessionId: string; scriptId: string }]; result: null };
  "budget:batch": { args: [sessionId: string]; result: BatchBudget | null };
  "budget:shorten": {
    args: [input: { sessionId: string; scriptIds: string[] }];
    result: ShortenReport;
  };
  "video:fit-budget": {
    args: [input: { sessionId: string; scriptIds: string[] }];
    result: FitReport;
  };
  "video:keep-over-budget": {
    args: [input: { sessionId: string; scriptId: string }];
    result: null;
  };
  "video:continue-at-ceiling": {
    args: [input: { sessionId: string; scriptId: string; shownUsd: number }];
    result: null;
  };
  "video:stop-at-ceiling": {
    args: [input: { sessionId: string; scriptId: string }];
    result: null;
  };
  "video:stop-all": { args: [input: { sessionId: string }]; result: null };
  "video:retry-shot": {
    args: [
      input: { sessionId: string; scriptId: string; shot: number; note?: string; model?: string },
    ];
    result: null;
  };
  "video:fix": {
    args: [input: { sessionId: string; scriptId: string; changes: FixChange[] }];
    result: null;
  };
  "video:draft-words": {
    args: [input: { sessionId: string; scriptId: string; line: number; text: string }];
    result: null;
  };
  "video:suggest-words": {
    args: [input: { sessionId: string; scriptId: string; line: number }];
    result: { text: string | null };
  };
  "video:restore": {
    args: [input: { sessionId: string; scriptId: string }];
    result: null;
  };
  "video:remake": {
    args: [input: { sessionId: string; scriptId: string }];
    result: null;
  };
  "video:fresh-picture": {
    args: [input: { sessionId: string; scriptId: string; frameId: string; fresh: boolean }];
    result: null;
  };
  "video:tempo": {
    args: [input: { sessionId: string; scriptId: string; tempo: number }];
    result: null;
  };
  "video:tempo-picked": {
    args: [input: { sessionId: string; tempo: number }];
    result: null;
  };
  "video:pick": {
    args: [input: { sessionId: string; scriptIds: string[]; picked: boolean }];
    result: null;
  };
  "video:models": {
    args: [input: { sessionId: string; scriptId: string; kind: ModelKind; id: string | null }];
    result: null;
  };
  "video:another": {
    args: [input: { sessionId: string; scriptId: string; speech: VideoModelId }];
    result: string;
  };
  "video:save": { args: [input: { sessionId: string; scriptId: string }]; result: string | null };
  "video:save-many": {
    args: [input: { sessionId: string }];
    result: { folder: string; failed: string[] } | null;
  };
  "video:save-folder": { args: []; result: string | null };
  "video:choose-save-folder": { args: []; result: string | null };
}

export type IpcChannel = keyof IpcContract;

export const IPC_CHANNELS = [
  "app:info",
  "app:open-data-dir",
  "storage:usage",
  "app:problem-report",
  "agent:connect-claude",
  "agent:spending",
  "agent:set-daily-limit",
  "agent:start-spending-over",
  "setup:export",
  "setup:import",
  "starters:add",
  "data-copy:size",
  "data-copy:export",
  "app:activity-export",
  "activity:screen",
  "dev:profiles",
  "dev:create-profile",
  "dev:switch-profile",
  "dev:delete-profile",
  "theme:set",
  "workspace:get",
  "series:create",
  "series:update",
  "series:answer-guide",
  "series:draft-guide",
  "series:delete",
  "series:budget-prices",
  "series:new-budget-prices",
  "series:set-budget",
  "series:pick-bookend",
  "notes:update",
  "notes:remove",
  "session:create",
  "session:update",
  "session:delete",
  "session:approve",
  "board:get",
  "chat:send",
  "chat:stop",
  "chat:discard",
  "chat:resend",
  "chat:choose",
  "chat:apply-fix",
  "chat:stage-files",
  "chat:pick-files",
  "chat:info",
  "chat:set-model",
  "ai:open-terminal",
  "board:variant",
  "board:retry",
  "board:copy",
  "board:duplicate",
  "board:delete",
  "board:restore",
  "board:pin",
  "board:undo",
  "board:set-product",
  "board:undo-change",
  "board:edit-line",
  "board:remove-line",
  "board:link-speaker",
  "assets:pick-images",
  "assets:stage-paths",
  "assets:create",
  "assets:update",
  "assets:delete",
  "assets:describe",
  "products:group",
  "assets:create-batch",
  "assets:check-place",
  "assets:estimate-clean",
  "assets:accept-place-finding",
  "assets:clean-place-photo",
  "voices:suggest",
  "voices:urls",
  "voices:default-take",
  "voices:make",
  "voices:pick-upload",
  "pictures:make",
  "material:list",
  "material:set-reusable",
  "material:remove",
  "material:add-to-character",
  "usage:balances",
  "usage:media-balance",
  "usage:stats",
  "product-key:status",
  "product-key:save",
  "ai:status",
  "ai:set-text-provider",
  "ai:install-claude",
  "ai:onboarded",
  "ai:finish-onboarding",
  "video:jobs",
  "video:clip-rates",
  "video:paid-work",
  "video:making",
  "video:start",
  "video:stage",
  "video:stage-stop",
  "video:direct",
  "video:make-all",
  "video:order-price",
  "video:order",
  "video:stop",
  "budget:batch",
  "budget:shorten",
  "video:fit-budget",
  "video:keep-over-budget",
  "video:continue-at-ceiling",
  "video:stop-at-ceiling",
  "video:stop-all",
  "video:retry-shot",
  "video:fix",
  "video:draft-words",
  "video:suggest-words",
  "video:restore",
  "video:remake",
  "video:fresh-picture",
  "video:tempo",
  "video:tempo-picked",
  "video:pick",
  "video:models",
  "video:another",
  "video:save",
  "video:save-many",
  "video:save-folder",
  "video:choose-save-folder",
] as const satisfies readonly IpcChannel[];

export interface IpcEvents {
  "workspace:changed": Workspace;
  "board:changed": { sessionId: string; board: Board };
  "chat:live": { sessionId: string; live: ChatLive | null };
  "video:job": { job: VideoJob; averages: StepAverages; clipRates: ClipRates };
  "video:job-removed": { sessionId: string; scriptId: string };
  "video:making": VideosBeingMade;
  "material:changed": { seriesId: string };
  "usage:media-balance": MediaBalance;
  "session:show-videos": { sessionId: string };
  "data-copy:progress": DataCopyProgress;
}

export type IpcEvent = keyof IpcEvents;

export const IPC_EVENTS = [
  "workspace:changed",
  "board:changed",
  "chat:live",
  "video:job",
  "video:job-removed",
  "video:making",
  "material:changed",
  "usage:media-balance",
  "session:show-videos",
  "data-copy:progress",
] as const satisfies readonly IpcEvent[];

type UnlistedAtCompileTime<All, Listed> =
  Exclude<All, Listed> extends never ? true : Exclude<All, Listed>;
const everyChannelIsListed: UnlistedAtCompileTime<IpcChannel, (typeof IPC_CHANNELS)[number]> = true;
const everyEventIsListed: UnlistedAtCompileTime<IpcEvent, (typeof IPC_EVENTS)[number]> = true;
void everyChannelIsListed;
void everyEventIsListed;

export interface HyanBridge {
  invoke<C extends IpcChannel>(
    channel: C,
    ...args: IpcContract[C]["args"]
  ): Promise<IpcContract[C]["result"]>;
  on<E extends IpcEvent>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
  platform: NodeJS.Platform;
  pathsForFiles(files: File[]): string[];
}
