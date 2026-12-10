import { modelName } from "@shared/models";
import {
  failedSegmentAt,
  frameFor,
  type JobShot,
  madeByProvider,
  modelsOf,
  type VideoJob,
} from "@shared/video-job";

export const segmentOfShot = (job: VideoJob, shot: JobShot) =>
  job.segments?.find((s) => s.id === shot.speech) ?? failedSegmentAt(job, shot.index);

export function otherModelOf(job: VideoJob, shot: JobShot): string | null {
  const models = modelsOf(job);
  const segment = shot.speech ? segmentOfShot(job, shot) : undefined;
  if (segment?.state === "done" && segment.model && segment.model !== models.speech) {
    return modelName("speech", segment.model);
  }
  if (shot.state === "done" && madeByProvider(shot) && shot.model && shot.model !== models.motion) {
    return modelName("motion", shot.model);
  }
  const frame = frameFor(job, shot);
  if (frame?.file && frame.source === "generated" && frame.model && frame.model !== models.image) {
    return modelName("image", frame.model);
  }
  return null;
}
