import { z } from "zod";
import type { ChatPart } from "../../../shared/ipc";
import type { ToolCost, ToolReach, ToolTerms } from "../../agent/outside-policy";
import type { Priced } from "../../agent/quotes";
import type * as board from "../../board";
import { withUndo } from "../../workspace-undo";
import { oneAtATime } from "../one-at-a-time";

export interface ToolHost {
  sessionId: string;
  log: board.TurnLog;
  label(text: string): void;
  offerChoices(question: string, options: string[]): void;
  proposeFix(fix: Omit<Extract<ChatPart, { type: "fix" }>, "type" | "id">): void;
  request: string;
  stopped: Promise<void>;
  outside: boolean;
  quoted?: Priced;
  notSpent?(usd: number): void;
}

export const STOPPED = Symbol("stopped");

export const unlessStopped = <T>(host: ToolHost, work: Promise<T>) =>
  Promise.race([work, host.stopped.then((): typeof STOPPED => STOPPED)]);

interface ToolDef<S extends z.ZodRawShape> {
  name: string;
  description: string;
  shape: S;
  pending: string;
  cost: ToolCost;
  needsOwnAi?: true;
  reach?: ToolReach;
  readOnly?: true;
  destructive?: true;
  price?(args: z.infer<z.ZodObject<S>>, host: ToolHost): Promise<Priced>;
  run(args: z.infer<z.ZodObject<S>>, host: ToolHost): Promise<string>;
  withoutSession?(args: z.infer<z.ZodObject<S>>): Promise<string>;
}

export interface Tool extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  pending: string;
  readOnly?: true;
  destructive?: true;
  price?(args: unknown, host: ToolHost): Promise<Priced>;
  execute(args: unknown, host: ToolHost): Promise<string>;
  withoutSession?(args: unknown): Promise<string>;
}

const sessionChanges = oneAtATime();

const parsedArgs = <S extends z.ZodRawShape>(shape: S, args: unknown) => {
  const parsed = z.object(shape).safeParse(args ?? {});
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed;
};

const pricedBy =
  <S extends z.ZodRawShape>(shape: S, price: NonNullable<ToolDef<S>["price"]>) =>
  (args: unknown, host: ToolHost) =>
    price(parsedArgs(shape, args).data, host);

export const define = <S extends z.ZodRawShape>(def: ToolDef<S>): Tool => ({
  name: def.name,
  description: def.description,
  shape: def.shape,
  pending: def.pending,
  cost: def.cost,
  ...(def.needsOwnAi ? { needsOwnAi: def.needsOwnAi } : {}),
  ...(def.reach ? { reach: def.reach } : {}),
  ...(def.readOnly ? { readOnly: def.readOnly } : {}),
  ...(def.destructive ? { destructive: def.destructive } : {}),
  ...(def.price ? { price: pricedBy(def.shape, def.price) } : {}),
  ...(def.withoutSession
    ? {
        withoutSession: (args: unknown) =>
          (def.withoutSession as NonNullable<typeof def.withoutSession>)(
            parsedArgs(def.shape, args).data,
          ),
      }
    : {}),
  async execute(args, host) {
    const parsed = parsedArgs(def.shape, args);
    if (def.readOnly) return def.run(parsed.data, host);
    return sessionChanges(
      host.sessionId,
      () => withUndo(host.sessionId, host.log, () => def.run(parsed.data, host)),
      host.stopped,
    );
  },
});
