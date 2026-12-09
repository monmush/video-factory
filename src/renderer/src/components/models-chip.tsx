import {
  AUTO_LABEL,
  AUTO_MODELS,
  type JobModels,
  MODEL_KINDS,
  type ModelKind,
  modelName,
  pickedLabel,
  type SeriesModels,
  unitPriceLabel,
  withModel,
} from "@shared/models";
import { AudioLines, Clapperboard, Image, type LucideIcon, MessagesSquare } from "lucide-react";
import { type ReactNode, useRef } from "react";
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
}: {
  kind: ModelKind;
  value: string | undefined;
  onPick: (id: string | null) => void;
  followLabel: string;
  followed: string;
  priceOf?: PriceOf;
}) {
  const models = MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [];
  return (
    <MenuRadioGroup
      value={value ?? FOLLOW}
      onValueChange={(id) => onPick(id === FOLLOW ? null : String(id))}
    >
      <MenuRadioItem value={FOLLOW}>
        <PickerRow
          name={followLabel}
          note={modelName(kind, followed)}
          price={priceOf(kind, followed)}
        />
      </MenuRadioItem>
      {models.map((model) => (
        <MenuRadioItem key={model.id} value={model.id}>
          <PickerRow name={model.name} price={priceOf(kind, model.id)} />
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

export interface SpeechInBudget {
  model: string;
  onOpen: () => void;
}

export function ModelRows({
  value,
  onPick,
  onClear,
  followLabel,
  clearLabel,
  followed,
  priceOf,
  budget,
}: {
  value: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
  onClear: () => void;
  followLabel: string;
  clearLabel: string;
  followed: JobModels;
  priceOf?: PriceOf;
  budget?: SpeechInBudget | undefined;
}) {
  const picked = MODEL_KINDS.some(({ kind }) => value?.[kind]);
  return (
    <>
      {MODEL_KINDS.map(({ kind, label }) => {
        const Icon = KIND_ICON[kind];
        const id = value?.[kind];
        if (kind === "speech" && budget) {
          return (
            <MenuItem key={kind} onClick={budget.onOpen}>
              <Icon aria-hidden />
              <span className="flex-1 pr-3">{label}</span>
              <span className="max-w-40 truncate text-xs font-medium text-foreground">
                {modelName(kind, budget.model)}
              </span>
            </MenuItem>
          );
        }
        const shownFollowed = budget && followed[kind] !== AUTO_MODELS[kind];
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

function budgetModelsLabel(value: SeriesModels | undefined, speech: string): string {
  const others = MODEL_KINDS.filter(({ kind }) => kind !== "speech" && value?.[kind]).length;
  const name = modelName("speech", speech);
  return others ? `${name} +${others}` : name;
}

export function ModelsMenu({
  trigger,
  ...rows
}: Parameters<typeof ModelRows>[0] & { trigger: ReactNode }) {
  const budgetAfterClose = useRef(false);
  const { budget } = rows;
  return (
    <Menu
      onOpenChangeComplete={(open) => {
        if (open || !budgetAfterClose.current) return;
        budgetAfterClose.current = false;
        budget?.onOpen();
      }}
    >
      {trigger}
      <MenuPopup align="start" className="min-w-72">
        <ModelRows
          {...rows}
          budget={
            budget && {
              ...budget,
              onOpen: () => {
                budgetAfterClose.current = true;
              },
            }
          }
        />
      </MenuPopup>
    </Menu>
  );
}

export function ModelsChip({
  value,
  onChange,
  labelled = true,
  followed = AUTO_MODELS,
  budget,
}: {
  value: SeriesModels | undefined;
  onChange: (next: SeriesModels) => void;
  labelled?: boolean;
  followed?: JobModels;
  budget?: SpeechInBudget | undefined;
}) {
  return (
    <ModelsMenu
      trigger={
        <MenuTrigger
          render={
            <SettingChip
              {...(labelled ? { label: MODELS_LABEL } : { "aria-label": MODELS_LABEL })}
              value={budget ? budgetModelsLabel(value, budget.model) : pickedLabel(value)}
            />
          }
        />
      }
      budget={budget}
      value={value}
      onPick={(kind, id) => onChange(withModel(value, kind, id))}
      onClear={() => onChange({})}
      followLabel={AUTO_LABEL}
      clearLabel="Dùng mặc định"
      followed={followed}
    />
  );
}
