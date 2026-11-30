import {
  AUTO_LABEL,
  AUTO_MODELS,
  type JobModels,
  MODEL_KINDS,
  type ModelKind,
  modelName,
  pickedLabel,
  type SeriesModels,
  withModel,
} from "@shared/models";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "./ui/menu";
import { SettingChip } from "./ui/setting-chip";

const FOLLOW = "follow";

export const MODELS_LABEL = "Mô hình";

export function ModelGroups({
  value,
  onPick,
  followLabel,
  followed,
}: {
  value: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
  followLabel: string;
  followed: JobModels;
}) {
  return (
    <>
      {MODEL_KINDS.map(({ kind, label, models }) => (
        <MenuGroup key={kind}>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          <MenuRadioGroup
            value={value?.[kind] ?? FOLLOW}
            onValueChange={(id) => onPick(kind, id === FOLLOW ? null : String(id))}
          >
            <MenuRadioItem value={FOLLOW}>
              <span className="flex items-baseline gap-3">
                {followLabel}
                <span className="ml-auto text-xs text-muted-foreground">
                  {modelName(kind, followed[kind])}
                </span>
              </span>
            </MenuRadioItem>
            {models.map((model) => (
              <MenuRadioItem key={model.id} value={model.id}>
                {model.name}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      ))}
    </>
  );
}

export function ModelsChip({
  value,
  onChange,
  labelled = true,
}: {
  value: SeriesModels | undefined;
  onChange: (next: SeriesModels) => void;
  labelled?: boolean;
}) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <SettingChip
            {...(labelled ? { label: MODELS_LABEL } : { "aria-label": MODELS_LABEL })}
            value={pickedLabel(value)}
          />
        }
      />
      <MenuPopup align="start" className="min-w-56">
        <ModelGroups
          value={value}
          onPick={(kind, id) => onChange(withModel(value, kind, id))}
          followLabel={AUTO_LABEL}
          followed={AUTO_MODELS}
        />
      </MenuPopup>
    </Menu>
  );
}
