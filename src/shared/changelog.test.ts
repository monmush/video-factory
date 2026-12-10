import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { releasesNewestFirst } from "./changelog";

test("the app's version is the newest build listed for users", () => {
  const { version } = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8"));
  expect(releasesNewestFirst[0]?.version).toBe(version);
});
