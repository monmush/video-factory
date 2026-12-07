import { describe, expect, it } from "vitest";
import { onLatest, unchangedSince } from "./latest";

interface Job {
  direction: string[];
  planned?: boolean;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function jobs() {
  const store = { job: { direction: ["cận mặt"] } as Job };
  const prepare = async (seen: Job) => {
    const direction = [...seen.direction];
    await tick();
    const replaces = unchangedSince(seen, () => true);
    if (!replaces(store.job)) throw new Error("in use");
    store.job = { direction, planned: true };
  };
  return { store, prepare };
}

describe("preparing a dàn dựng while a wish is saved", () => {
  it("prepares again from the newer wish instead of writing the older one back", async () => {
    const { store, prepare } = jobs();
    const staging = onLatest(() => store.job, prepare);
    store.job = { direction: ["cận mặt", "góc rộng ở câu cuối"] };
    await staging;
    expect(store.job).toEqual({ direction: ["cận mặt", "góc rộng ở câu cuối"], planned: true });
  });

  it("prepares once when nothing changes meanwhile", async () => {
    const { store, prepare } = jobs();
    let reads = 0;
    await onLatest(() => {
      reads++;
      return store.job;
    }, prepare);
    expect(reads).toBe(1);
    expect(store.job.planned).toBe(true);
  });
});
