import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { usePersistentToggle } from "@/lib/shell-state";
import { cn } from "@/lib/utils";

export function ArchivedGroup({
  storageKey,
  className,
  label = "Đã lưu trữ",
  children,
}: {
  storageKey: string;
  className: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, toggle] = usePersistentToggle(storageKey, false);
  return (
    <div className="flex flex-col gap-px">
      <button
        type="button"
        aria-expanded={open}
        className={cn("flex cursor-pointer items-center gap-1.5 text-left", className)}
        onClick={toggle}
      >
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        {label}
      </button>
      {open && children}
    </div>
  );
}
