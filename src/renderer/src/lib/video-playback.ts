export function playAtTempo(video: HTMLVideoElement, tempo: number) {
  video.preservesPitch = true;
  video.defaultPlaybackRate = tempo;
  video.playbackRate = tempo;
}

export const PLAYER_FRAME =
  "aspect-[9/16] rounded-xl bg-black object-contain shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_2px_6px_rgb(0_0_0/0.1)]";
