import { mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withClaim } from "./folder-claim";

const quick = { staleMs: 200, retryMs: 20 };

async function abandonedClaim() {
  const path = join(await mkdtemp(join(tmpdir(), "claim-")), "claim.lock");
  await writeFile(path, "");
  return path;
}

describe("claiming the connection folder after a crash", () => {
  it("keeps trying until the abandoned claim goes stale, then opens the connection", async () => {
    const path = await abandonedClaim();
    const opened = await withClaim(
      path,
      async () => "opened",
      async () => true,
      quick,
    );
    expect(opened).toBe("opened");
  });

  it("stops trying once a live copy answers", async () => {
    const path = await abandonedClaim();
    await utimes(path, new Date(), new Date(Date.now() + 60_000));
    let asked = 0;
    const opened = await withClaim(
      path,
      async () => "opened",
      async () => ++asked < 3,
      quick,
    );
    expect(opened).toBeNull();
    expect(asked).toBe(3);
  });
});
