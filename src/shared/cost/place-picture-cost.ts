import { DEFAULT_PICTURE_MODEL, type PictureShape, picturePriceUsd } from "../picture-models";
import type { JobCut, VideoJob } from "../video-job";
import type { PaidItem } from "./charges";
import type { StepEstimate } from "./estimate";
import type { CostPart } from "./parts";

export const PLACE_PICTURE = "Ảnh bối cảnh";
export const PLACE_PICTURE_STEP = "place-picture";
export const PLACE_PICTURE_SHAPE: PictureShape = "9:16";

export const placePictureUsd = () => picturePriceUsd(DEFAULT_PICTURE_MODEL, PLACE_PICTURE_SHAPE);

export const placePictureToMake = (job: Pick<VideoJob, "placePicture">) =>
  Boolean(job.placePicture && !job.placePicture.made);

const inUse = (cut: JobCut): PaidItem[] =>
  cut.placePicture?.costUsd === undefined
    ? []
    : [
        {
          step: PLACE_PICTURE_STEP,
          kind: "still",
          usd: cut.placePicture.costUsd,
          billed: Boolean(cut.placePicture.costBilled),
        },
      ];

const steps = (job: VideoJob): StepEstimate[] => {
  const picture = job.placePicture;
  if (!picture) return [];
  const madeElsewhere = picture.made && picture.costUsd === undefined;
  return [
    {
      key: PLACE_PICTURE_STEP,
      group: PLACE_PICTURE,
      label: PLACE_PICTURE,
      quantity: "1 ảnh",
      usd: madeElsewhere ? 0 : (picture.costUsd ?? placePictureUsd()),
    },
  ];
};

const toMakeUsd = (job: VideoJob) => (placePictureToMake(job) ? placePictureUsd() : 0);

const stepLabel = (step: string) => (step === PLACE_PICTURE_STEP ? PLACE_PICTURE : null);

export const placePictureCost: CostPart = {
  inUse,
  steps,
  toMakeUsd,
  inFlightUsd: () => 0,
  stepLabel,
};
