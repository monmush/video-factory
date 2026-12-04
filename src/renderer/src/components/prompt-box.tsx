import type { ReactNode } from "react";

export function PromptBox({
  id,
  value,
  onChange,
  onBlur,
  placeholder,
  maxLength,
  rows = 4,
  disabled,
  top,
  note,
  tools,
  action,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  placeholder: string;
  maxLength?: number;
  rows?: number;
  disabled?: boolean;
  top?: ReactNode;
  note?: string | null;
  tools?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border bg-card shadow-xs/5 ring-ring/24 transition-shadow focus-within:border-ring focus-within:ring-[3px]">
      {top && <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">{top}</div>}
      <textarea
        id={id}
        value={value}
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        style={{ minHeight: `${rows * 1.625 + 1.2}em` }}
        className="block field-sizing-content max-h-72 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 leading-relaxed outline-none placeholder:text-placeholder disabled:opacity-64"
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onBlur?.(e.target.value)}
      />
      {note && <p className="px-3.5 pb-1 text-xs text-warning-foreground">{note}</p>}
      {(tools || action) && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 p-2.5 pt-1.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{tools}</div>
          {action}
        </div>
      )}
    </div>
  );
}
