import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { SettingChip } from "@/components/ui/setting-chip";
import { PickerRow } from "./models-chip";

export interface Choice<T> {
  value: T;
  label: string;
  price?: string;
  disabled?: boolean;
}

export function ChoiceChip<T extends string | number>({
  label,
  value,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  choices: Choice<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const priced = choices.some((c) => c.price);
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={
          <SettingChip
            aria-label={label}
            className="disabled:pointer-events-none disabled:opacity-64"
            value={choices.find((c) => c.value === value)?.label ?? String(value)}
          />
        }
      />
      <MenuPopup align="start" className={priced ? "min-w-48" : undefined}>
        <MenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next !== value) onChange(next as T);
          }}
        >
          {choices.map((choice) => (
            <MenuRadioItem
              key={choice.value}
              value={choice.value}
              disabled={choice.disabled ?? false}
            >
              {priced ? <PickerRow name={choice.label} price={choice.price} /> : choice.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
