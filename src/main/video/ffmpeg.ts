import { spawn } from "node:child_process";
import { access, constants, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { app } from "electron";
import { type DeliveryInput, deliveryGraph } from "../../shared/bookends";
import { MIX, type MixInput, mixGraph, type SoundRole } from "../../shared/sound";
import type { SpeedUp } from "../../shared/speech";

const EXTRA_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];

function bundledDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, "bin");
  return join(app.getAppPath(), "resources", "bin", `${process.platform}-${process.arch}`);
}

export const FFMPEG_MISSING = "Chưa cài FFmpeg trên máy này";

const found = new Map<string, string>();

async function find(name: "ffmpeg" | "ffprobe"): Promise<string> {
  const cached = found.get(name);
  if (cached) return cached;
  const dirs = [
    bundledDir(),
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean),
    ...EXTRA_DIRS,
  ];
  for (const dir of dirs) {
    const path = join(dir, name);
    try {
      await access(path, constants.X_OK);
      found.set(name, path);
      return path;
    } catch {}
  }
  throw new Error(FFMPEG_MISSING);
}

function run(
  bin: string,
  args: string[],
  onStdout?: (chunk: string) => void,
  onStderr?: (all: string) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let all = "";
    child.stdout.on("data", (d: Buffer) => {
      const text = d.toString();
      out += text;
      onStdout?.(text);
    });
    child.stderr.on("data", (d: Buffer) => {
      err = (err + d.toString()).slice(-4000);
      if (onStderr) all += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      onStderr?.(all);
      if (code === 0) resolve(out);
      else reject(new Error(`FFmpeg lỗi (${code}): ${err.trim().split("\n").at(-1) ?? ""}`));
    });
  });
}

const ffmpeg = async (args: string[], onStdout?: (chunk: string) => void) =>
  run(await find("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", ...args], onStdout);

export async function assertFfmpegBeforeAnyPaidStep(): Promise<void> {
  await find("ffmpeg");
  await find("ffprobe");
}

export async function probeSeconds(path: string): Promise<number> {
  const out = await run(await find("ffprobe"), [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=nw=1:nk=1",
    path,
  ]);
  const seconds = Number.parseFloat(out.trim());
  if (!Number.isFinite(seconds)) throw new Error("Không đọc được độ dài tệp");
  return seconds;
}

export async function fixtureClip(
  video: string,
  seconds: number,
  out: string,
  { width, height }: Size,
): Promise<void> {
  await ffmpeg([
    "-stream_loop",
    "-1",
    "-i",
    video,
    "-t",
    seconds.toFixed(3),
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`,
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    out,
  ]);
}

export const OUTPUT = { fps: 30, sampleRate: 44100 };

export type Size = { width: number; height: number };

export const frameCount = (start: number, end: number, fps = OUTPUT.fps) =>
  Math.max(1, Math.round(end * fps) - Math.round(start * fps));

export async function insertSilence(
  source: string,
  sourceSec: number,
  inserts: { at: number; sec: number }[],
  out: string,
): Promise<void> {
  const holds = [...inserts].sort((a, b) => a.at - b.at);
  const format = `aresample=${OUTPUT.sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const pieces: string[] = [];
  const filters: string[] = [];
  const edges = [0, ...holds.map((h) => Math.min(h.at, sourceSec)), sourceSec];
  const parts = edges.slice(0, -1).map((start, i) => ({ start, end: edges[i + 1] as number }));
  filters.push(`[0:a]${format},asplit=${parts.length}${parts.map((_, i) => `[p${i}]`).join("")}`);
  parts.forEach((part, i) => {
    filters.push(
      `[p${i}]atrim=start=${part.start.toFixed(3)}:end=${part.end.toFixed(3)},asetpts=PTS-STARTPTS[g${i}]`,
    );
  });
  holds.forEach((_, j) => {
    filters.push(`[${j + 1}:a]${format}[z${j}]`);
  });
  parts.forEach((part, i) => {
    if (part.end - part.start > 0.0005) pieces.push(`[g${i}]`);
    else filters.push(`[g${i}]anullsink`);
    if (i < holds.length) pieces.push(`[z${i}]`);
  });
  filters.push(`${pieces.join("")}concat=n=${pieces.length}:v=0:a=1[out]`);
  await ffmpeg([
    "-i",
    source,
    ...holds.flatMap((h) => [
      "-f",
      "lavfi",
      "-t",
      h.sec.toFixed(3),
      "-i",
      `anullsrc=r=${OUTPUT.sampleRate}:cl=stereo`,
    ]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "160k",
    out,
  ]);
}

export async function frameAt(video: string, seconds: number, out: string): Promise<void> {
  await ffmpeg(["-ss", seconds.toFixed(3), "-i", video, "-frames:v", "1", "-q:v", "2", out]);
}

export async function smallPicture(picture: string, out: string): Promise<void> {
  await ffmpeg(["-i", picture, "-frames:v", "1", "-q:v", "4", out]);
}

export async function stillClip(
  image: string,
  frames: number,
  out: string,
  { width, height }: Size,
): Promise<void> {
  const { fps } = OUTPUT;
  await ffmpeg([
    "-i",
    image,
    "-vf",
    `scale=${width * 3}:${height * 3}:force_original_aspect_ratio=increase,crop=${width * 3}:${height * 3},` +
      `zoompan=z='1+0.07*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps},` +
      "setsar=1,format=yuv420p",
    "-frames:v",
    String(frames),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "19",
    out,
  ]);
}

export async function exactClip(
  clip: string,
  frames: number,
  out: string,
  { width, height }: Size,
): Promise<void> {
  const { fps } = OUTPUT;
  await ffmpeg([
    "-i",
    clip,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=10`,
    "-frames:v",
    String(frames),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "19",
    out,
  ]);
}

const assPathOf = (assFile: string) =>
  assFile.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");

export async function assembleOverDialogue(
  clips: string[],
  dialogue: string,
  assFile: string | null,
  listFile: string,
  out: string,
  totalSec: number,
  onProgress: (share: number) => void,
): Promise<void> {
  await writeFile(
    listFile,
    clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n"),
    "utf8",
  );
  const subtitles = assFile ? ["-vf", `ass='${assPathOf(assFile)}'`] : [];
  await ffmpeg(
    [
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-i",
      dialogue,
      "-map",
      "0:v",
      "-map",
      "1:a",
      ...subtitles,
      "-af",
      `aresample=${OUTPUT.sampleRate},aformat=channel_layouts=stereo`,
      "-t",
      totalSec.toFixed(3),
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "19",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      "-progress",
      "pipe:1",
      "-nostats",
      out,
    ],
    (chunk) => {
      const match = /out_time_us=(\d+)/.exec(chunk);
      if (match && totalSec > 0) onProgress(Math.min(1, Number(match[1]) / 1e6 / totalSec));
    },
  );
}

export async function renderDelivery(input: {
  body: string;
  tempo: number;
  intro?: string;
  outro?: string;
  out: string;
}): Promise<void> {
  const { filter, inputs } = deliveryGraph({
    tempo: input.tempo,
    intro: Boolean(input.intro),
    outro: Boolean(input.outro),
  });
  const paths: Record<DeliveryInput, string | undefined> = {
    intro: input.intro,
    body: input.body,
    outro: input.outro,
  };
  await ffmpeg([
    ...inputs.flatMap((role) => ["-i", paths[role] as string]),
    "-filter_complex",
    filter,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "19",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    input.out,
  ]);
}

export async function probeStreams(path: string): Promise<{ video: boolean; audio: boolean }> {
  const out = await run(await find("ffprobe"), [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type",
    "-of",
    "csv=p=0",
    path,
  ]);
  const kinds = out.split("\n").map((line) => line.trim());
  return { video: kinds.includes("video"), audio: kinds.includes("audio") };
}

export async function bookendClip(source: string, out: string, size: Size): Promise<void> {
  const { width, height } = size;
  const seconds = (await probeSeconds(source)).toFixed(3);
  const { audio } = await probeStreams(source);
  const level = audio && audible(await integratedLufs(source)) ? await finalLevel(source) : null;
  const picture =
    `[0:v:0]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,fps=${OUTPUT.fps},setsar=1,format=yuv420p,` +
    `tpad=stop_mode=clone:stop_duration=${seconds}[v]`;
  const stereo = `aresample=${OUTPUT.sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo,apad[a]`;
  const sound = level ? `[0:a:0]${level},${stereo}` : `[1:a]${stereo}`;
  await ffmpeg([
    "-i",
    source,
    ...(level
      ? []
      : ["-f", "lavfi", "-t", seconds, "-i", `anullsrc=r=${OUTPUT.sampleRate}:cl=stereo`]),
    "-filter_complex",
    `${picture};${sound}`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-t",
    seconds,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "18",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    String(OUTPUT.sampleRate),
    "-ac",
    "2",
    "-movflags",
    "+faststart",
    out,
  ]);
}

const FIXTURE_SOUND: Record<SoundRole, (seconds: string) => string> = {
  ambience: (t) => `anoisesrc=color=brown:amplitude=0.5:duration=${t},lowpass=f=900,highpass=f=60`,
  spot: (t) => `sine=frequency=3000:duration=${t},afade=t=out:st=0:d=${t}`,
};

export async function fixtureSound(role: SoundRole, seconds: number, out: string): Promise<void> {
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    FIXTURE_SOUND[role](seconds.toFixed(3)),
    "-ac",
    "2",
    "-ar",
    String(OUTPUT.sampleRate),
    "-c:a",
    "libmp3lame",
    "-b:a",
    "128k",
    out,
  ]);
}

export interface Loudness {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

const lastJson = (text: string): Loudness | null => {
  const start = text.lastIndexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Loudness;
  } catch {
    return null;
  }
};

async function loudnessOf(input: string[], filter: string): Promise<Loudness | null> {
  let log = "";
  await run(
    await find("ffmpeg"),
    ["-hide_banner", "-nostats", ...input, "-af", filter, "-f", "null", "-"],
    undefined,
    (all) => {
      log = all;
    },
  );
  return lastJson(log);
}

const SILENT_LUFS = -70;

export async function integratedLufs(path: string): Promise<number> {
  const found = await loudnessOf(["-i", path], "loudnorm=print_format=json");
  const lufs = Number(found?.input_i);
  return Number.isFinite(lufs) ? lufs : SILENT_LUFS;
}

export const audible = (lufs: number) => lufs > SILENT_LUFS + 1;

export async function mixSoundtrack(input: {
  voice: string;
  layers: { path: string; mix: MixInput }[];
  totalSec: number;
  out: string;
}): Promise<void> {
  const voiceLufs = await integratedLufs(input.voice);
  const { filter, loops } = mixGraph(
    audible(voiceLufs) ? voiceLufs : MIX.voiceLufs,
    input.layers.map((l) => l.mix),
    input.totalSec,
  );
  const mixed = `${input.out}.mix.wav`;
  await ffmpeg([
    "-i",
    input.voice,
    ...input.layers.flatMap((l, i) => [...(loops[i] ? ["-stream_loop", "-1"] : []), "-i", l.path]),
    "-filter_complex",
    filter,
    "-map",
    "[mix]",
    "-ar",
    String(OUTPUT.sampleRate),
    "-c:a",
    "pcm_s16le",
    mixed,
  ]);
  await normaliseLoudness(mixed, input.out);
}

const FINAL_LEVEL = `I=${MIX.finalLufs}:TP=${MIX.finalTruePeak}:LRA=${MIX.finalLra}`;

async function finalLevel(source: string): Promise<string> {
  const measured = await loudnessOf(
    ["-i", source, "-vn"],
    `loudnorm=${FINAL_LEVEL}:print_format=json`,
  );
  return measured
    ? `loudnorm=${FINAL_LEVEL}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`
    : `loudnorm=${FINAL_LEVEL}`;
}

async function normaliseLoudness(source: string, out: string): Promise<void> {
  await ffmpeg([
    "-i",
    source,
    "-af",
    `${await finalLevel(source)},aresample=${OUTPUT.sampleRate}`,
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    out,
  ]);
}

export const VOICE_SAMPLE = { maxSec: 12, lufs: -18, truePeak: -1.5, lra: 11 } as const;

export async function voiceSample(source: string, out: string): Promise<void> {
  const trim = `atrim=0:${VOICE_SAMPLE.maxSec},asetpts=PTS-STARTPTS,aformat=channel_layouts=mono`;
  const target = `I=${VOICE_SAMPLE.lufs}:TP=${VOICE_SAMPLE.truePeak}:LRA=${VOICE_SAMPLE.lra}`;
  const measured = await loudnessOf(["-i", source], `${trim},loudnorm=${target}:print_format=json`);
  const level = measured
    ? `loudnorm=${target}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`
    : `loudnorm=${target}`;
  await ffmpeg([
    "-i",
    source,
    "-vn",
    "-af",
    `${trim},${level},aresample=${OUTPUT.sampleRate}`,
    "-ac",
    "1",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "128k",
    out,
  ]);
}

export async function silenceLog(path: string, noiseDb: number, minSec: number): Promise<string> {
  let log = "";
  await run(
    await find("ffmpeg"),
    [
      "-hide_banner",
      "-nostats",
      "-i",
      path,
      "-vn",
      "-af",
      `silencedetect=n=${noiseDb}dB:d=${minSec}`,
      "-f",
      "null",
      "-",
    ],
    undefined,
    (all) => {
      log = all;
    },
  );
  return log;
}

const FRAME_RMS = "lavfi.astats.Overall.RMS_level";

export async function frameRmsLevelsDb(path: string): Promise<number[]> {
  const out = await run(await find("ffmpeg"), [
    "-hide_banner",
    "-nostats",
    "-i",
    path,
    "-vn",
    "-af",
    `astats=metadata=1:reset=1,ametadata=print:key=${FRAME_RMS}:file=-`,
    "-f",
    "null",
    "-",
  ]);
  return [...out.matchAll(/RMS_level=(\S+)/g)].map((m) => Number.parseFloat(m[1] as string));
}

const SHORTEST_PART_SEC = 0.001;

function spokenParts(piece: { from: number; to: number; speedUp?: SpeedUp }) {
  const sped = piece.speedUp;
  if (!sped) return [{ from: piece.from, to: piece.to, rate: 1 }];
  return [
    { from: piece.from, to: sped.from, rate: 1 },
    { from: sped.from, to: sped.to, rate: sped.rate },
    { from: sped.to, to: piece.to, rate: 1 },
  ].filter((part) => part.to - part.from >= SHORTEST_PART_SEC);
}

function spokenPieceGraph(piece: { from: number; to: number; speedUp?: SpeedUp }, format: string) {
  const parts = spokenParts(piece);
  const trims = parts.map(
    (part, i) =>
      `[s${i}]atrim=start=${part.from.toFixed(3)}:end=${part.to.toFixed(3)},asetpts=PTS-STARTPTS` +
      `${part.rate > 1 ? `,atempo=${part.rate.toFixed(3)}` : ""},${format}[p${i}]`,
  );
  return [
    `[0:a]asplit=${parts.length}${parts.map((_, i) => `[s${i}]`).join("")}`,
    ...trims,
    `${parts.map((_, i) => `[p${i}]`).join("")}concat=n=${parts.length}:v=0:a=1[out]`,
  ].join(";");
}

export async function joinSpeech(
  pieces: { clip: string; from: number; to: number; speedUp?: SpeedUp }[],
  work: string,
  out: string,
): Promise<void> {
  const format = `aresample=${OUTPUT.sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const trimmed: { path: string; gainDb: number }[] = [];
  for (const [i, piece] of pieces.entries()) {
    const path = join(work, `speech-${String(i + 1).padStart(2, "0")}.wav`);
    await ffmpeg([
      "-i",
      piece.clip,
      "-vn",
      "-filter_complex",
      spokenPieceGraph(piece, format),
      "-map",
      "[out]",
      "-c:a",
      "pcm_s16le",
      path,
    ]);
    const lufs = await integratedLufs(path);
    trimmed.push({ path, gainDb: audible(lufs) ? MIX.voiceLufs - lufs : 0 });
  }
  const filters = trimmed.map((p, i) => `[${i}:a]${format},volume=${p.gainDb.toFixed(2)}dB[p${i}]`);
  filters.push(
    `${trimmed.map((_, i) => `[p${i}]`).join("")}concat=n=${trimmed.length}:v=0:a=1[out]`,
  );
  await ffmpeg([
    ...trimmed.flatMap((p) => ["-i", p.path]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "160k",
    out,
  ]);
}

function spedPictureFilter(seekedTo: number, speedUp: SpeedUp | undefined): string {
  if (!speedUp) return "";
  const a = Math.max(0, speedUp.from - seekedTo).toFixed(3);
  const b = Math.max(0, speedUp.to - seekedTo).toFixed(3);
  const r = speedUp.rate.toFixed(3);
  return `setpts='if(lt(T,${a}),T,if(lt(T,${b}),${a}+(T-${a})/${r},${a}+(${b}-${a})/${r}+T-${b}))/TB',`;
}

export async function speechShotClip(
  clip: string,
  fromSec: number,
  frames: number,
  out: string,
  { width, height }: Size,
  speedUp?: SpeedUp,
): Promise<void> {
  const { fps } = OUTPUT;
  const lead = Math.max(0, -fromSec);
  const seekedTo = Math.max(0, fromSec);
  await ffmpeg([
    "-ss",
    seekedTo.toFixed(3),
    "-i",
    clip,
    "-vf",
    `${spedPictureFilter(seekedTo, speedUp)}scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p,` +
      `tpad=start_mode=clone:start_duration=${lead.toFixed(3)}:stop_mode=clone:stop_duration=10`,
    "-frames:v",
    String(frames),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "19",
    out,
  ]);
}

export async function fixtureSpeechClip(input: {
  still: string;
  voice: string;
  seconds: number;
  speech: { start: number; end: number };
  out: string;
  size: Size;
}): Promise<void> {
  const { width, height } = input.size;
  const total = input.seconds.toFixed(3);
  const delay = Math.round(input.speech.start * 1000);
  await ffmpeg([
    "-loop",
    "1",
    "-framerate",
    String(OUTPUT.fps),
    "-t",
    total,
    "-i",
    input.still,
    "-stream_loop",
    "-1",
    "-i",
    input.voice,
    "-filter_complex",
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=yuv420p[v];` +
      `[1:a]atrim=0:${(input.speech.end - input.speech.start).toFixed(3)},asetpts=PTS-STARTPTS,` +
      `adelay=${delay}|${delay},apad=whole_dur=${total},atrim=0:${total}[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-t",
    total,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    input.out,
  ]);
}

export async function fixtureReading(input: {
  voice: string;
  leadSec: number;
  speechSec: number;
  tailSec: number;
  silent: boolean;
  out: string;
}): Promise<void> {
  const total = (input.leadSec + input.speechSec + input.tailSec).toFixed(3);
  const delay = Math.round(input.leadSec * 1000);
  await ffmpeg([
    "-stream_loop",
    "-1",
    "-i",
    input.voice,
    "-filter_complex",
    `[0:a]atrim=0:${input.speechSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `${input.silent ? "volume=0," : ""}adelay=${delay}|${delay},apad=whole_dur=${total},atrim=0:${total}[a]`,
    "-map",
    "[a]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "160k",
    input.out,
  ]);
}

export async function heldTo(video: string, seconds: number, out: string): Promise<void> {
  const total = seconds.toFixed(3);
  await ffmpeg([
    "-i",
    video,
    "-filter_complex",
    `[0:v]tpad=stop_mode=clone:stop_duration=${total}[v];` +
      `[0:a]aresample=${OUTPUT.sampleRate},apad=whole_dur=${total}[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-t",
    total,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "19",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    out,
  ]);
}

export async function withNewSound(input: {
  video: string;
  sound: string;
  seconds: number;
  out: string;
}): Promise<void> {
  const total = input.seconds.toFixed(3);
  await ffmpeg([
    "-i",
    input.video,
    "-i",
    input.sound,
    "-filter_complex",
    `[1:a]aresample=${OUTPUT.sampleRate},apad=whole_dur=${total},atrim=0:${total}[a]`,
    "-map",
    "0:v:0",
    "-map",
    "[a]",
    "-t",
    total,
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    input.out,
  ]);
}

export async function audioPart(source: string, seconds: number, out: string): Promise<void> {
  await ffmpeg([
    "-i",
    source,
    "-t",
    seconds.toFixed(3),
    "-vn",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    out,
  ]);
}

export async function asMp3(source: string, out: string): Promise<void> {
  await ffmpeg([
    "-i",
    source,
    "-vn",
    "-ac",
    "2",
    "-ar",
    String(OUTPUT.sampleRate),
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    out,
  ]);
}
