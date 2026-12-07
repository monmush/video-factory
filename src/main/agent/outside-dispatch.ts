import { z } from "zod";
import {
  offeredOutside,
  outsideError,
  outsideRefusal,
  outsideText,
  type ToolTerms,
} from "./outside-policy";
import { asOutsideWork, PaidFromOutside } from "./outside-work";

export type OutsideAnswer =
  | { kind: "text"; text: string }
  | { kind: "image"; text: string; data: string; mimeType: "image/jpeg" };

export interface OutsideEntry extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly?: true;
  destructive?: true;
  call(args: Record<string, unknown>): Promise<OutsideAnswer>;
}

export type OutsideContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export type OutsideResult = {
  content: OutsideContent[];
  isError?: true;
};

export const NO_SUCH_TOOL = "Không có công cụ này. Xem lại danh sách công cụ.";

export const offered = (entries: readonly OutsideEntry[]) => entries.filter(offeredOutside);

const annotations = (entry: OutsideEntry) => ({
  readOnlyHint: entry.readOnly === true,
  destructiveHint: entry.readOnly !== true && entry.destructive === true,
  openWorldHint: false,
});

export function listed(entries: readonly OutsideEntry[]) {
  return offered(entries).map((entry) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(z.object(entry.shape)) as Record<
      string,
      unknown
    >;
    return {
      name: entry.name,
      description: entry.description,
      inputSchema: { ...inputSchema, type: "object" as const },
      annotations: annotations(entry),
    };
  });
}

const failed = (text: string): OutsideResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

function fieldProblem(issue: z.core.$ZodIssue): string {
  const field = issue.path.map(String).join(".");
  if (issue.code === "too_big" && issue.origin === "string") {
    return `${field} dài quá ${issue.maximum} ký tự`;
  }
  return field;
}

function invalidArguments(error: z.ZodError): string {
  const fields = [...new Set(error.issues.map(fieldProblem).filter(Boolean))];
  return fields.length
    ? `Tham số chưa đúng: ${fields.join(", ")}. Xem lại mô tả của công cụ.`
    : "Tham số chưa đúng. Xem lại mô tả của công cụ.";
}

function shown(answer: OutsideAnswer, roots: readonly string[]): OutsideResult {
  const text: OutsideContent = { type: "text", text: outsideText(answer.text, roots) };
  return answer.kind === "text"
    ? { content: [text] }
    : { content: [text, { type: "image", data: answer.data, mimeType: answer.mimeType }] };
}

export async function callOutside(
  entries: readonly OutsideEntry[],
  request: { name: string; args: unknown; ownTextAi: boolean; roots: readonly string[] },
): Promise<OutsideResult> {
  const entry = offered(entries).find((e) => e.name === request.name);
  if (!entry) return failed(NO_SUCH_TOOL);
  const refused = outsideRefusal(entry, request.ownTextAi);
  if (refused) return failed(refused);
  const parsed = z.object(entry.shape).safeParse(request.args ?? {});
  if (!parsed.success) return failed(invalidArguments(parsed.error));
  try {
    return shown(await asOutsideWork(() => entry.call(parsed.data)), request.roots);
  } catch (error) {
    if (error instanceof PaidFromOutside) {
      console.error(`[agent] ${entry.name} tried to spend money from outside`);
    } else {
      console.warn(`[agent] ${entry.name} failed:`, error);
    }
    return failed(
      outsideError(error instanceof Error ? error.message : String(error), request.roots),
    );
  }
}
