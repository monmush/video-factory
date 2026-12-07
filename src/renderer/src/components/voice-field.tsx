import { formatSmallCost } from "@shared/credits";
import type { VoiceSampleAsk, VoiceSuggestion, VoiceTake } from "@shared/ipc";
import {
  cleanSpoken,
  DEFAULT_VOICE_MODEL,
  MAX_SPOKEN_CHARS,
  RECOMMENDED_VOICE_MODELS,
  VOICE_MODELS,
  type VoiceModel,
  type VoiceModelId,
  voiceModel,
  voiceSampleUsd,
} from "@shared/voice-models";
import { VOICE_PREVIEW_TEXT } from "@shared/voice-request";
import { nextVariant, type VoiceTakes, withoutTake } from "@shared/voice-takes";
import { MAX_VOICE_CHARS } from "@shared/voices";
import { LoaderCircle, Upload } from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { ModelPicker, type PickerGroup } from "./model-picker";
import { PromptBox } from "./prompt-box";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Textarea } from "./ui/textarea";
import { usePlayer, VoiceTakesList } from "./voice-takes-list";

const SUGGEST_AFTER_MS = 1000;

const MODEL_GROUPS = [
  { label: "Theo mô tả", group: "described" },
  { label: "Giọng có sẵn", group: "preset" },
] as const;

const priceText = (model: VoiceModelId, spoken: string) =>
  `~${formatSmallCost(voiceSampleUsd(model, spoken))}`;

const RECOMMENDED = "Đề xuất";

function pickerGroups(spoken: string): PickerGroup[] {
  const row = (m: VoiceModel) => ({
    id: m.id,
    name: m.name,
    price: priceText(m.id, spoken),
    ...(RECOMMENDED_VOICE_MODELS.includes(m.id) ? { note: RECOMMENDED } : {}),
  });
  const recommended = RECOMMENDED_VOICE_MODELS.map(voiceModel);
  const others = VOICE_MODELS.filter((m) => !RECOMMENDED_VOICE_MODELS.includes(m.id));
  return [
    { models: recommended.map(row) },
    ...MODEL_GROUPS.map(({ label, group }) => ({
      label,
      models: others.filter((m) => m.group === group).map(row),
    })).filter((g) => g.models.length > 0),
  ];
}

export function VoiceField({
  value,
  shown,
  fallback,
  name,
  description,
  disabled,
  onChange,
  voices,
  onVoicesChange,
  saved,
  onEarlierVoice,
  onMakingChange,
}: {
  value: string;
  shown: string;
  fallback: string;
  name: string;
  description: string;
  disabled?: boolean;
  onChange: (typed: string | null) => void;
  voices: VoiceTakes;
  onVoicesChange: Dispatch<SetStateAction<VoiceTakes>>;
  saved: VoiceSampleAsk | null;
  onEarlierVoice: () => void;
  onMakingChange: (making: boolean) => void;
}) {
  const suggestions = useVoiceSuggestions(name, description);
  const player = usePlayer();
  const { urls, remember } = useVoiceUrls(voices.takes.map((t) => t.file));
  useDefaultTake(saved, voices, onVoicesChange, onEarlierVoice);
  const [spoken, setSpoken] = useState(
    () => voices.takes.find((t) => t.file === voices.inUse)?.spoken ?? VOICE_PREVIEW_TEXT,
  );
  const [model, setModel] = useState<VoiceModelId | null>(null);
  const [making, setMaking] = useState(false);
  const [makeFailed, setMakeFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickFailed, setPickFailed] = useState<string | null>(null);
  const sentence = cleanSpoken(spoken);

  useEffect(() => onMakingChange(making || picking), [making, picking, onMakingChange]);

  const addTake = (take: VoiceTake, url: string) => {
    remember(take.file, url);
    onVoicesChange((v) => ({
      takes: [take, ...v.takes.filter((t) => t.file !== take.file)],
      inUse: take.file,
    }));
    player.toggle(url);
  };

  const make = async () => {
    const modelId = model ?? DEFAULT_VOICE_MODEL;
    player.stop();
    setMakeFailed(null);
    setMaking(true);
    try {
      const made = await api.invoke("voices:make", {
        text: value,
        name,
        description,
        model,
        spoken: sentence,
        variant: nextVariant(voices.takes, modelId),
      });
      addTake(made.take, made.url);
    } catch (e) {
      const reason = errorMessage(e);
      setMakeFailed(reason ? `Không tạo được giọng: ${reason}` : "Không tạo được giọng");
    } finally {
      setMaking(false);
    }
  };

  const pick = async () => {
    setPicking(true);
    setPickFailed(null);
    try {
      const picked = await api.invoke("voices:pick-upload");
      if (picked) addTake(picked.take, picked.url);
    } catch (e) {
      setPickFailed(errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  const remove = (take: VoiceTake) => {
    const url = urls[take.file];
    if (url && player.playing === url) player.stop();
    onVoicesChange((v) => withoutTake(v.takes, v.inUse, take.file, (file) => Boolean(urls[file])));
  };

  const hasVersions = making || voices.takes.some((t) => urls[t.file] !== null);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {hasVersions && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-medium">Giọng</span>
          <VoiceTakesList
            takes={voices.takes}
            inUse={voices.inUse}
            urls={urls}
            making={making}
            player={player}
            onUse={(file) => onVoicesChange((v) => ({ ...v, inUse: file }))}
            onRemove={remove}
          />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor="character-voice" className="font-medium">
          Mô tả giọng
        </label>
        <PromptBox
          id="character-voice"
          rows={2}
          maxLength={MAX_VOICE_CHARS}
          value={shown}
          placeholder={fallback}
          disabled={disabled}
          onChange={(text) => onChange(text.trim() ? text : "")}
          onBlur={(text) => {
            if (!text.trim()) onChange(null);
          }}
          top={
            suggestions.length > 0 &&
            suggestions.map((s) => (
              <Button
                key={s.text}
                variant="outline"
                size="xs"
                className="rounded-full"
                disabled={disabled}
                title={s.text}
                onClick={() => onChange(s.text)}
              >
                {s.label}
              </Button>
            ))
          }
          tools={
            <>
              <Button
                variant="outline"
                size="xs"
                disabled={disabled || picking}
                title="Dùng 12 giây đầu của tệp"
                onClick={pick}
              >
                {picking ? <LoaderCircle className="animate-spin" /> : <Upload />}
                Tải giọng lên
              </Button>
              <ModelPicker
                value={model}
                onChange={(id) => setModel(id === null ? null : (id as VoiceModelId))}
                auto={{
                  name: voiceModel(DEFAULT_VOICE_MODEL).name,
                  price: priceText(DEFAULT_VOICE_MODEL, sentence),
                }}
                groups={pickerGroups(sentence)}
                disabled={disabled}
              />
            </>
          }
          action={
            <HoldButton
              tone="outline"
              size="sm"
              className="shrink-0"
              disabled={disabled || making}
              onHold={make}
            >
              Giữ để tạo giọng
              <ButtonPrice>{priceText(model ?? DEFAULT_VOICE_MODEL, sentence)}</ButtonPrice>
            </HoldButton>
          }
        />
        {makeFailed && <span className="text-xs text-destructive-foreground">{makeFailed}</span>}
        {pickFailed && <span className="text-xs text-destructive-foreground">{pickFailed}</span>}
      </div>
      <SpokenSentence value={spoken} onChange={setSpoken} disabled={disabled} />
    </div>
  );
}

function SpokenSentence({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (spoken: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">Câu đọc mẫu</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={value}>
          “{value}”
        </span>
        <Button variant="ghost" size="xs" disabled={disabled} onClick={() => setOpen(true)}>
          Sửa
        </Button>
      </div>
    );
  }

  const close = () => {
    onChange(cleanSpoken(value));
    setOpen(false);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor="character-voice-spoken" className="text-xs text-muted-foreground">
        Câu đọc mẫu
      </label>
      <Textarea
        id="character-voice-spoken"
        rows={3}
        maxLength={MAX_SPOKEN_CHARS}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex justify-end gap-1">
        {cleanSpoken(value) !== VOICE_PREVIEW_TEXT && (
          <Button variant="ghost" size="xs" onClick={() => onChange(VOICE_PREVIEW_TEXT)}>
            Dùng câu mặc định
          </Button>
        )}
        <Button variant="ghost" size="xs" onClick={close}>
          Xong
        </Button>
      </div>
    </div>
  );
}

function useVoiceUrls(files: string[]) {
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  const unknown = files.filter((f) => !(f in urls)).join("\n");

  useEffect(() => {
    if (!unknown) return;
    let live = true;
    api
      .invoke("voices:urls", unknown.split("\n"))
      .then((found) => live && setUrls((u) => ({ ...u, ...found })))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [unknown]);

  const remember = useCallback(
    (file: string, url: string) => setUrls((u) => ({ ...u, [file]: url })),
    [],
  );
  return { urls, remember };
}

function useDefaultTake(
  saved: VoiceSampleAsk | null,
  voices: VoiceTakes,
  onVoicesChange: Dispatch<SetStateAction<VoiceTakes>>,
  onFound: () => void,
) {
  const first = useRef({ saved, empty: !voices.takes.length && !voices.inUse });

  useEffect(() => {
    const { saved: ask, empty } = first.current;
    if (!ask || !empty) return;
    let live = true;
    api
      .invoke("voices:default-take", ask)
      .then((take) => {
        if (!live || !take) return;
        onFound();
        onVoicesChange((v) =>
          v.takes.length || v.inUse ? v : { takes: [take], inUse: take.file },
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [onVoicesChange, onFound]);
}

function useVoiceSuggestions(name: string, description: string) {
  const [list, setList] = useState<VoiceSuggestion[]>([]);
  const latest = useRef({ name, description });
  latest.current = { name, description };
  const asked = useRef<string | null>(null);
  const opened = useRef(true);

  useEffect(() => {
    const wanted = description.trim();
    const first = opened.current;
    opened.current = false;
    if (!wanted) return;
    const ask = () => {
      if (asked.current === wanted) return;
      asked.current = wanted;
      api
        .invoke("voices:suggest", { name: latest.current.name, description: wanted })
        .then((found) => {
          if (asked.current === wanted) setList(found);
        })
        .catch(() => {
          if (asked.current === wanted) setList([]);
        });
    };
    if (first) {
      ask();
      return;
    }
    const timer = window.setTimeout(ask, SUGGEST_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [description]);

  return list;
}
