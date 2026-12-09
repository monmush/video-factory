import { cn } from "@/lib/utils";

export type Fact = string | null | undefined | false;

export function Facts({ parts, className }: { parts: readonly Fact[]; className?: string }) {
  const shown = parts.filter((part): part is string => Boolean(part));
  if (shown.length === 0) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2", className)}>
      {shown.map((part) => (
        <span key={part}>{part}</span>
      ))}
    </span>
  );
}
