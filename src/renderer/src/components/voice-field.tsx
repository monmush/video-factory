import { VOICE_SAMPLE_USD } from "@shared/cost/rates";
import { estimateText } from "@shared/cost/table";
import type { UploadedVoice, VoiceSuggestion } from "@shared/ipc";
import { cleanVoiceText, guessVoiceTraits, MAX_VOICE_CHARS, spokenTraits } from "@shared/voices";
import { LoaderCircle, Play, Square, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./ui/tabs";
import { Textarea } from "./ui/textarea";

const SUGGEST_AFTER_MS = 1000;
const SAMPLE_CHECK_AFTER_MS = 250;

type VoiceSource = "made" | "upload";

export function VoiceField({
  value,
  shown,
  fallback,
  name,
  description,
  disabled,
  onChange,
  uploaded,
  onUploadedChange,
}: {
  value: string;
  shown: string;
  fallback: string;
  name: string;
  description: string;
  disabled?: boolean;
  onChange: (typed: string | null) => void;
  uploaded: string | null;
  onUploadedChange: (file: string | null) => void;
}) {
  const suggestions = useVoiceSuggestions(name, description);
  const player = usePlayer();
  const upload = useUploadedVoice(uploaded);
  const [source, setSource] = useState<VoiceSource>(uploaded ? "upload" : "made");
  const lastUploaded = useRef(uploaded);
  const [picking, setPicking] = useState(false);
  const [pickFailed, setPickFailed] = useState<string | null>(null);
  const changeLocked = disabled || picking;

  const choose = (next: VoiceSource) => {
    if (changeLocked || next === source) return;
    player.stop();
    setPickFailed(null);
    setSource(next);
    onUploadedChange(next === "upload" ? lastUploaded.current : null);
  };

  const pick = async () => {
    setPicking(true);
    setPickFailed(null);
    try {
      const picked = await api.invoke("voices:pick-upload");
      if (!picked) return;
      upload.remember(picked);
      lastUploaded.current = picked.file;
      onUploadedChange(picked.file);
      player.toggle(picked.url);
    } catch (e) {
      setPickFailed(errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  const playing = upload.url ? player.playing === upload.url : false;

  return (
    <Tabs
      value={source}
      onValueChange={(next) => choose(next === "upload" ? "upload" : "made")}
      className="flex flex-col gap-1.5"
    >
      <div className="flex min-h-6 items-center justify-between gap-2">
        <label htmlFor="character-voice" className="font-medium">
          Giọng nói
        </label>
        <TabsList>
          <TabsTab value="made">AI tạo</TabsTab>
          <TabsTab value="upload">Tải lên</TabsTab>
        </TabsList>
      </div>
      <TabsPanel value="made" className="flex flex-col gap-1.5">
        <Textarea
          id="character-voice"
          rows={2}
          className="field-sizing-content min-h-16"
          maxLength={MAX_VOICE_CHARS}
          value={shown}
          placeholder={fallback}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.trim() ? e.target.value : "")}
          onBlur={(e) => {
            if (!e.target.value.trim()) onChange(null);
          }}
        />
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <Button
                key={s.text}
                variant="outline"
                size="xs"
                disabled={disabled}
                title={s.text}
                onClick={() => onChange(s.text)}
              >
                {s.label}
              </Button>
            ))}
          </div>
        )}
        <ListenControl text={value} name={name} description={description} player={player} />
      </TabsPanel>
      <TabsPanel value="upload" className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {upload.url && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => upload.url && player.toggle(upload.url)}
            >
              {playing ? <Square className="fill-current" /> : <Play />}
              {playing ? "Dừng" : "Nghe thử"}
            </Button>
          )}
          {upload.url !== undefined && (
            <Button
              variant="outline"
              size="xs"
              disabled={changeLocked}
              title="Dùng 12 giây đầu của tệp"
              onClick={pick}
            >
              <Upload />
              {upload.url ? "Đổi tệp" : "Chọn tệp"}
            </Button>
          )}
        </div>
        {pickFailed && <span className="text-xs text-destructive-foreground">{pickFailed}</span>}
      </TabsPanel>
    </Tabs>
  );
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

function sampleKey(text: string, name: string, description: string): string {
  const clean = cleanVoiceText(text);
  if (!clean) return "";
  const { gender, age } = spokenTraits(clean, guessVoiceTraits(name, description));
  return JSON.stringify([clean, gender, age ?? null]);
}

function useUploadedVoice(file: string | null) {
  const [known, setKnown] = useState<{ file: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!file || known?.file === file) return;
    let live = true;
    api
      .invoke("voices:sample", { text: "", name: "", description: "", uploaded: file })
      .then((r) => live && setKnown({ file, url: r.url }))
      .catch(() => live && setKnown({ file, url: null }));
    return () => {
      live = false;
    };
  }, [file, known]);

  const remember = useCallback((picked: UploadedVoice) => setKnown(picked), []);
  const url = !file ? null : known?.file === file ? known.url : undefined;
  return { url, remember };
}

type Player = ReturnType<typeof usePlayer>;

function ListenControl({
  text,
  name,
  description,
  player,
}: {
  text: string;
  name: string;
  description: string;
  player: Player;
}) {
  const [known, setKnown] = useState<{ key: string; url: string | null } | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const key = sampleKey(text, name, description);
  const latestKey = useRef(key);
  latestKey.current = key;

  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = window.setTimeout(() => {
      api
        .invoke("voices:sample", { text, name, description })
        .then((r) => live && setKnown({ key, url: r.url }))
        .catch(() => live && setKnown({ key, url: null }));
    }, SAMPLE_CHECK_AFTER_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [key, text, name, description]);

  const { stop } = player;
  useEffect(() => {
    if (key) stop();
  }, [key, stop]);

  if (!key) return null;
  if (making === key) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        Đang tạo giọng…
      </span>
    );
  }
  const url = known?.key === key ? known.url : undefined;
  if (url === undefined) return null;

  const make = async (channel: "voices:make" | "voices:remake") => {
    const madeKey = key;
    player.stop();
    setFailed(null);
    setMaking(madeKey);
    try {
      const made = await api.invoke(channel, { text, name, description });
      setKnown({ key: madeKey, url: made.url });
      if (latestKey.current === madeKey) player.toggle(made.url);
    } catch {
      setFailed(madeKey);
    } finally {
      setMaking((current) => (current === madeKey ? null : current));
    }
  };

  const price = <ButtonPrice>{estimateText(VOICE_SAMPLE_USD)}</ButtonPrice>;
  const playing = url !== null && player.playing === url;

  return (
    <span className="flex flex-wrap items-center gap-2">
      {url ? (
        <>
          <Button variant="outline" size="xs" onClick={() => player.toggle(url)}>
            {playing ? <Square className="fill-current" /> : <Play />}
            {playing ? "Dừng" : "Nghe thử"}
          </Button>
          <HoldButton tone="outline" size="xs" onHold={() => make("voices:remake")}>
            Tạo lại
            {price}
          </HoldButton>
        </>
      ) : (
        <HoldButton tone="outline" size="xs" onHold={() => make("voices:make")}>
          Giữ để tạo giọng
          {price}
        </HoldButton>
      )}
      {failed === key && (
        <span className="text-xs text-destructive-foreground">Không tạo được giọng</span>
      )}
    </span>
  );
}

function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const current = useRef<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    current.current = null;
    setPlaying(null);
  }, []);

  const toggle = useCallback(
    (url: string) => {
      const wasPlaying = current.current === url;
      stop();
      if (wasPlaying) return;
      const clip = new Audio(url);
      clip.onended = () => {
        if (audio.current === clip) stop();
      };
      audio.current = clip;
      current.current = url;
      setPlaying(url);
      clip.play().catch(() => {
        if (audio.current === clip) stop();
      });
    },
    [stop],
  );

  useEffect(() => () => audio.current?.pause(), []);

  return { playing, toggle, stop };
}
