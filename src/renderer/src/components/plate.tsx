import type { ReactNode } from "react";
import kinhMan from "@/assets/plates/kinh-man.webp";
import { cn } from "@/lib/utils";

const PLATES = {
  "kinh-man": kinhMan,
} as const;

export type PlateName = keyof typeof PLATES;

export function Plate({
  name,
  className,
  children,
}: {
  name: PlateName;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-2xl bg-black text-white", className)}
    >
      <img
        src={PLATES[name]}
        alt=""
        draggable={false}
        className="absolute inset-0 -z-10 size-full object-cover"
      />
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.45),rgb(0_0_0/0.15)_70%)]" />
      <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-white/10 ring-inset" />
      {children}
    </div>
  );
}
