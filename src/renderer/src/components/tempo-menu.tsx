import { pickedTempo, TEMPOS, type Tempo, tempoLabel } from "@shared/tempo";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./ui/menu";

export function InlineMenuTrigger({ label, value }: { label: string; value: ReactNode }) {
  return (
    <MenuTrigger
      render={
        <button
          type="button"
          aria-label={label}
          className="-mx-1 inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-md px-1 text-xs font-medium text-foreground tabular-nums outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent/60"
        >
          {value}
          <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
        </button>
      }
    />
  );
}

function TempoChoices({
  value,
  onChange,
}: {
  value: Tempo | null;
  onChange: (tempo: Tempo) => void;
}) {
  return (
    <MenuPopup align="start" className="min-w-24">
      <MenuRadioGroup value={value} onValueChange={(next) => onChange(pickedTempo(next) ?? 1)}>
        {TEMPOS.map((tempo) => (
          <MenuRadioItem key={tempo} value={tempo} className="tabular-nums">
            {tempoLabel(tempo)}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuPopup>
  );
}

export function TempoMenu({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (tempo: Tempo) => void;
}) {
  const current = pickedTempo(value) ?? 1;
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-muted-foreground">Tốc độ</span>
      <Menu>
        <InlineMenuTrigger label={`Tốc độ: ${tempoLabel(current)}`} value={tempoLabel(current)} />
        <TempoChoices value={current} onChange={onChange} />
      </Menu>
    </span>
  );
}

export function SharedTempoMenu({
  values,
  onChange,
}: {
  values: readonly number[];
  onChange: (tempo: Tempo) => void;
}) {
  const shared = values.every((v) => v === values[0]) ? (pickedTempo(values[0]) ?? null) : null;
  return (
    <Menu>
      <MenuTrigger
        disabled={values.length === 0}
        render={
          <Button
            variant="outline"
            aria-label={shared === null ? "Tốc độ" : `Tốc độ: ${tempoLabel(shared)}`}
          />
        }
      >
        <span className="text-muted-foreground">Tốc độ</span>
        {shared !== null && <span className="tabular-nums">{tempoLabel(shared)}</span>}
        <ChevronDown aria-hidden />
      </MenuTrigger>
      <TempoChoices value={shared} onChange={onChange} />
    </Menu>
  );
}
