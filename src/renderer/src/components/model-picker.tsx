import { AUTO_LABEL } from "@shared/models";
import { MODELS_LABEL } from "./models-chip";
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

const AUTO = "auto";

export interface PickerModel {
  id: string;
  name: string;
  price: string;
  note?: string;
}

export interface PickerGroup {
  label?: string;
  models: PickerModel[];
}

function PickerRow({ name, note, price }: { name: string; note?: string; price: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-3">
      <span className="min-w-0 truncate">
        {name}
        {note && <span className="ml-1.5 text-xs text-muted-foreground">{note}</span>}
      </span>
      <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{price}</span>
    </span>
  );
}

export function ModelPicker({
  value,
  onChange,
  auto,
  groups,
  disabled,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  auto: { name: string; price: string };
  groups: PickerGroup[];
  disabled?: boolean;
}) {
  const picked = groups.flatMap((g) => g.models).find((m) => m.id === value);
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={<SettingChip label={MODELS_LABEL} value={picked?.name ?? AUTO_LABEL} />}
      />
      <MenuPopup align="start" className="min-w-72">
        <MenuRadioGroup
          value={picked?.id ?? AUTO}
          onValueChange={(id) => onChange(id === AUTO ? null : String(id))}
        >
          <MenuRadioItem value={AUTO}>
            <PickerRow name={AUTO_LABEL} note={auto.name} price={auto.price} />
          </MenuRadioItem>
          {groups.map((group, index) => (
            <MenuGroup key={group.label ?? index}>
              {group.label && <MenuGroupLabel>{group.label}</MenuGroupLabel>}
              {group.models.map((model) => (
                <MenuRadioItem key={model.id} value={model.id}>
                  <PickerRow name={model.name} note={model.note} price={model.price} />
                </MenuRadioItem>
              ))}
            </MenuGroup>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
