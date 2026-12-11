import { inGroups, RECOMMENDED_LABEL } from "@shared/model-groups";
import {
  AUTO_LABEL,
  AUTO_MODELS,
  type JobModels,
  MODEL_KIND_ORDER,
  MODEL_KINDS,
  type ModelChoice,
  type ModelKind,
  modelName,
  type SeriesModels,
  unitPriceLabel,
  unitPriceRule,
  withModel,
} from "@shared/models";
import { AudioLines, Clapperboard, Image, type LucideIcon, MessagesSquare } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useClipRates } from "@/lib/video-jobs";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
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
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

const FOLLOW = "follow";

export const MODELS_LABEL = "Mô hình";

const KIND_ICON: Record<ModelKind, LucideIcon> = {
  image: Image,
  speech: MessagesSquare,
  motion: Clapperboard,
  sound: AudioLines,
};

export interface KindPricing {
  autoModel: (kind: ModelKind) => string;
  overBudget: (kind: ModelKind, id: string) => string | null;
  allowed: (kind: ModelKind, id: string) => boolean;
}

const PRICE_CLASS = "ml-auto shrink-0 text-xs text-muted-foreground tabular-nums";

function PriceText({ price, rule }: { price: string; rule?: string | null | undefined }) {
  if (!rule) return <span className={PRICE_CLASS}>{price}</span>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn(PRICE_CLASS, "underline decoration-dotted")} />}>
        {price}
      </TooltipTrigger>
      <TooltipPopup side="right" align="center" className="max-w-xs text-xs">
        {rule}
      </TooltipPopup>
    </Tooltip>
  );
}

export function PickerRow({
  name,
  note,
  price,
  priceRule,
}: {
  name: string;
  note?: string;
  price?: string;
  priceRule?: string | null;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-3">
      <span className="min-w-0 truncate">
        {name}
        {note && <span className="ml-1.5 text-xs text-muted-foreground">{note}</span>}
      </span>
      {price && <PriceText price={price} rule={priceRule} />}
    </span>
  );
}

export function ModelChoiceRows({
  choices,
  price,
  priceRule,
  disabled,
}: {
  choices: readonly ModelChoice[];
  price: (id: string) => string;
  priceRule?: (id: string) => string | null;
  disabled?: (id: string) => boolean;
}) {
  return inGroups(choices).map((group, index) => (
    <MenuGroup key={group.label ?? index}>
      {group.label && <MenuGroupLabel>{group.label}</MenuGroupLabel>}
      {group.models.map((model) => (
        <MenuRadioItem key={model.id} value={model.id} disabled={disabled?.(model.id) ?? false}>
          <PickerRow
            name={model.name}
            {...(model.recommended ? { note: RECOMMENDED_LABEL } : {})}
            price={price(model.id)}
            priceRule={priceRule?.(model.id) ?? null}
          />
        </MenuRadioItem>
      ))}
    </MenuGroup>
  ));
}

export const SUBMENU_POPUP = "max-h-(--available-height) min-w-72 overflow-y-auto";

export function KindChoices({
  kind,
  value,
  onPick,
  followLabel,
  followed,
  pricing,
}: {
  kind: ModelKind;
  value: string | undefined;
  onPick: (id: string | null) => void;
  followLabel: string;
  followed: string;
  pricing?: KindPricing | undefined;
}) {
  const rates = useClipRates();
  const models = MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [];
  const auto = pricing?.autoModel(kind) ?? followed;
  return (
    <MenuRadioGroup
      value={value ?? FOLLOW}
      onValueChange={(id) => onPick(id === FOLLOW ? null : String(id))}
    >
      <MenuRadioItem value={FOLLOW}>
        <PickerRow
          name={followLabel}
          note={modelName(kind, auto)}
          price={unitPriceLabel(kind, auto, rates)}
          priceRule={unitPriceRule(kind, auto, rates)}
        />
      </MenuRadioItem>
      <ModelChoiceRows
        choices={models}
        disabled={(id) => (pricing ? !pricing.allowed(kind, id) : false)}
        price={(id) => pricing?.overBudget(kind, id) ?? unitPriceLabel(kind, id, rates)}
        priceRule={(id) => (pricing?.overBudget(kind, id) ? null : unitPriceRule(kind, id, rates))}
      />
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
  pricing,
  kinds = MODEL_KIND_ORDER,
}: {
  value: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
  onClear: () => void;
  followLabel: string;
  clearLabel: string;
  followed: JobModels;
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
