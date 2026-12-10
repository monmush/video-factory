import { directionAt } from "@shared/direction";
import { unstarted } from "@shared/edit-in-place";
import { mediaUrl, type Script } from "@shared/ipc";
import type { Route } from "@shared/live-plan";
import { sceneBrief, sceneFraming, sceneSeconds } from "@shared/scene";
import {
  MERGE_WISH,
  mergeAt,
  mergeSideOf,
  type SceneAction,
  sceneAction,
} from "@shared/scene-actions";
import { isRead } from "@shared/speech";
import { type JobFrame, type JobShot, jobPace, type VideoJob } from "@shared/video-job";
import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/api";
import { removeScriptLine } from "@/lib/board-notice";
import { useAction } from "@/lib/use-action";
import { useWorkspace } from "@/lib/workspace";

export const WIDE_PX = 650;

export const FILTER_FROM_SCENES = 12;

export type Filter = Route | "reused";

export function useWidth() {
  const [width, setWidth] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!element) return;
    observer.current = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.current.observe(element);
  }, []);
  return [ref, width] as const;
}

export interface Selection {
  anchor: number;
  active: number;
  range: number[];
  texts: string[];
}

export const single = (index: number, job: VideoJob | null): Selection => ({
  anchor: index,
  active: index,
  range: [index],
  texts: [job?.shots[index]?.text ?? ""],
});

export const rowId = (scriptId: string, index: number) => `scene-${scriptId}-${index}`;

export function useSceneTools(
  sessionId: string,
  script: Script,
  job: VideoJob,
  editableStatus: boolean,
) {
  const { assets } = useWorkspace();
  const { error, run } = useAction();
  const ids = { sessionId, scriptId: script.id };
  const open = unstarted(job);
  const keyframes = job.live?.plan.keyframes ?? [];
  const pendingWish = (shot: JobShot) => {
    const wanted = directionAt(job.direction, shot.text)?.want;
    if (!wanted || !job.stagedDirection) return undefined;
    return directionAt(job.stagedDirection, shot.text)?.want === wanted ? undefined : wanted;
  };
  const toMerge = (shot: JobShot) => mergeSideOf(pendingWish(shot));
  const editable = open && !script.changing && editableStatus;
  const changed = open ? job.reworded : undefined;
  return {
    job,
    open,
    editable,
    error,
    run,
    ids,
    speakerOf: (shot: JobShot) => {
      if (!shot.text.trim()) return "";
      const line = job.lines[shot.lineIndex];
      const character = assets.find((a) => a.id === (line?.characterId ?? shot.characterId));
      return character?.name ?? line?.speaker ?? shot.speaker ?? "";
    },
    framing: (shot: JobShot) => sceneFraming(shot, keyframes),
    read: (shot: JobShot) =>
      Boolean(job.segments?.some((s) => isRead(s) && s.shots.includes(shot.index))),
    seconds: (shot: JobShot) => sceneSeconds(shot, jobPace(job)),
    pendingWish,
    toMerge,
    briefOf: (shot: JobShot) => (toMerge(shot) ? undefined : pendingWish(shot)) ?? sceneBrief(shot),
    directed: (shot: JobShot) =>
      Boolean(directionAt(job.direction, shot.text)) && !mergeAt(job.direction, shot),
    reworded: (shot: JobShot) =>
      Array.isArray(changed?.scenes) && changed.scenes.includes(shot.index),
    actionOf: (shot: JobShot) =>
      editable && !toMerge(shot) ? sceneAction(job, script.lines, shot) : null,
    act: (shot: JobShot, action: SceneAction) =>
      run(() =>
        action.kind === "merge"
          ? api.invoke("video:direct", { ...ids, words: shot.text, want: MERGE_WISH[action.into] })
          : removeScriptLine(sessionId, script.id, { index: action.index, was: action.was }),
      ),
    unmerge: (shot: JobShot) =>
      run(() => api.invoke("video:direct", { ...ids, words: shot.text, want: "" })),
    saveBrief: (shot: JobShot, value: string) => {
      const want = value.replace(/\s+/g, " ").trim();
      const had = directionAt(job.direction, shot.text);
      if (want === (pendingWish(shot) ?? sceneBrief(shot) ?? "") || (!want && !had)) return;
      void run(() => api.invoke("video:direct", { ...ids, words: shot.text, want }));
    },
    setFresh: (frame: JobFrame, fresh: boolean) =>
      run(() => api.invoke("video:fresh-picture", { ...ids, frameId: frame.id, fresh })),
  };
}

export type SceneTools = ReturnType<typeof useSceneTools>;

export function pictureOf(job: VideoJob, frame: JobFrame): string | null {
  if (frame.file) return mediaUrl.video(job.sessionId, job.scriptId, frame.file);
  if (frame.materialFile && !frame.fresh)
    return mediaUrl.material(job.seriesId, frame.materialFile);
  return null;
}
