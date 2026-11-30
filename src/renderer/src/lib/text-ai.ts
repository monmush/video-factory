import { useEffect, useState } from "react";
import { api } from "./api";

let lastKnownPaid = true;

const readPaid = (): Promise<boolean> =>
  api.invoke("ai:status").then(
    (status) => status.textProvider !== "claude-code",
    () => true,
  );

const refreshPaid = (): Promise<boolean> =>
  readPaid().then((paid) => {
    lastKnownPaid = paid;
    return paid;
  });

void refreshPaid();

export function usePaidTextAi(): boolean {
  const [paid, setPaid] = useState(lastKnownPaid);
  useEffect(() => {
    let live = true;
    void refreshPaid().then((now) => live && setPaid(now));
    return () => {
      live = false;
    };
  }, []);
  return paid;
}
