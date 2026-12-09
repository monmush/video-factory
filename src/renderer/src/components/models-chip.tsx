import {
  AUTO_LABEL,
  AUTO_MODELS,
  type JobModels,
  MODEL_KIND_ORDER,
  MODEL_KINDS,
  type ModelKind,
  modelName,
  type SeriesModels,
  unitPriceLabel,
  withModel,
} from "@shared/models";
import { AudioLines, Clapperboard, Image, type LucideIcon, MessagesSquare } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "./ui/menu";
import { SettingChip } from "./ui/setting-chip";

const FOLLOW = "follow";

export const MODELS_LABEL = "Mô hình";

const KIND_ICON: Record<ModelKind, LucideIcon> = {
  image: Image,
  speech: MessagesSquare,
  motion: Clapperboard,
  sound: AudioLines,
};

export type PriceOf = (kind: ModelKind, id: string) => string;

export interface KindPricing {
  priceOf: PriceOf;
  autoPriceOf: (kind: ModelKind) => string;
  allowed: (kind: ModelKind, id: string) => boolean;
}

export function PickerRow({ name, note, price }: { name: string; note?: string; price?: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-3">
      <span className="min-w-0 truncate">
        {name}
        {note && <span className="ml-1.5 text-xs text-muted-foreground">{note}</span>}
      </span>
      {price && (
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{price}</span>
      )}
    </span>
  );
}

export const SUBMENU_POPUP = "max-h-(--available-height) min-w-72 overflow-y-auto";

export function KindChoices({
  kind,
  value,
  onPick,
  followLabel,
  followed,
  priceOf = unitPriceLabel,
  pricing,
}: {
  kind: ModelKind;
  value: string | undefined;
  onPick: (id: string | null) => void;
  followLabel: string;
  followed: string;
  priceOf?: PriceOf;
  pricing?: KindPricing | undefined;
}) {
  const models = MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [];
  const price = pricing?.priceOf ?? priceOf;
  return (
    <MenuRadioGroup
      value={value ?? FOLLOW}
      onValueChange={(id) => onPick(id === FOLLOW ? null : String(id))}
    >
      <MenuRadioItem value={FOLLOW}>
        <PickerRow
          name={followLabel}
          note={modelName(kind, followed)}
          price={pricing ? pricing.autoPriceOf(kind) : price(kind, followed)}
        />
      </MenuRadioItem>
      {models.map((model) => (
        <MenuRadioItem
          key={model.id}
          value={model.id}
          disabled={pricing ? !pricing.allowed(kind, model.id) : false}
        >
          <PickerRow name={model.name} price={price(kind, model.id)} />
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

export function ModelRows({
  value,
  onPick,
  onClear,
  followLabel,
  clearLabel,
  followed,
  priceOf,
  pricing,
  kinds = MODEL_KIND_ORDER,
}: {
  value: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
  onClear: () => void;
  followLabel: string;
  clearLabel: string;
  followed: JobModels;
  priceOf?: PriceOf;
  pricing?: KindPricing | undefined;
  kinds?: readonly ModelKind[];
}) {
  const shown = MODEL_KINDS.filter(({ kind }) => kinds.includes(kind));
  const picked = shown.some(({ kind }) => value?.[kind]);
  return (
    <>
      {shown.map(({ kind, label }) => {
        const Icon = KIND_ICON[kind];
        const id = value?.[kind];
        const shownFollowed = followed[kind] !== AUTO_MODELS[kind];
        return (
          <MenuSub key={kind}>
            <MenuSubTrigger>
              <Icon aria-hidden />
              <span className="flex-1 pr-3">{label}</span>
              <span
                className={cn(
                  "max-w-40 truncate text-xs",
                  id ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {id
                  ? modelName(kind, id)
                  : shownFollowed
                    ? modelName(kind, followed[kind])
                    : followLabel}
              </span>
            </MenuSubTrigger>
            <MenuPopup side="inline-end" align="start" className={SUBMENU_POPUP}>
              <KindChoices
                kind={kind}
                value={id}
                onPick={(next) => onPick(kind, next)}
                followLabel={followLabel}
                followed={followed[kind]}
                priceOf={priceOf}
                pricing={pricing}
              />
            </MenuPopup>
          </MenuSub>
        );
      })}
      {picked && (
        <>
          <MenuSeparator />
          <MenuItem onClick={onClear}>{clearLabel}</MenuItem>
        </>
      )}
    </>
  );
}

export function modelsInUseLabel(
  value: SeriesModels | undefined,
  followed: JobModels,
  kinds: readonly ModelKind[] = MODEL_KIND_ORDER,
): string {
  const names = kinds.flatMap((kind) => {
    const id = value?.[kind] ?? (followed[kind] !== AUTO_MODELS[kind] ? followed[kind] : null);
    return id ? [modelName(kind, id)] : [];
  });
  const [first] = names;
  if (!first) return AUTO_LABEL;
  return names.length > 1 ? `${first} +${names.length - 1}` : first;
}

export function ModelsMenu({
  trigger,
  ...rows
}: Parameters<typeof ModelRows>[0] & { trigger: ReactNode }) {
  return (
    <Menu>
      {trigger}
      <MenuPopup align="start" className="min-w-72">
        <ModelRows {...rows} />
      </MenuPopup>
    </Menu>
  );
}

export function ModelsChip({
  value,
  onChange,
  labelled = true,
  followed = AUTO_MODELS,
  pricing,
  kinds = MODEL_KIND_ORDER,
}: {
  value: SeriesModels | undefined;
  onChange: (next: SeriesModels) => void;
  labelled?: boolean;
  followed?: JobModels;
  pricing?: KindPricing | undefined;
  kinds?: readonly ModelKind[];
}) {
  return (
    <ModelsMenu
      trigger={
        <MenuTrigger
          render={
            <SettingChip
              {...(labelled ? { label: MODELS_LABEL } : { "aria-label": MODELS_LABEL })}
              value={modelsInUseLabel(value, followed, kinds)}
            />
          }
        />
      }
      value={value}
      onPick={(kind, id) => onChange(withModel(value, kind, id))}
      onClear={() => onChange({})}
      followLabel={AUTO_LABEL}
      clearLabel="Dùng mặc định"
      followed={followed}
      pricing={pricing}
      kinds={kinds}
    />
  );
}
