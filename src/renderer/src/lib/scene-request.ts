import { useSyncExternalStore } from "react";

export interface SceneRequest {
  scriptId: string;
  line: number;
  words?: string;
}

let pending: SceneRequest | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function requestScene(request: SceneRequest) {
  pending = request;
  for (const listener of listeners) listener();
}

export function useSceneRequest(scriptId: string): SceneRequest | null {
  const request = useSyncExternalStore(subscribe, () => pending);
  return request?.scriptId === scriptId ? request : null;
}

export function sceneRequestTaken(request: SceneRequest) {
  if (pending !== request) return;
  pending = null;
  for (const listener of listeners) listener();
}
