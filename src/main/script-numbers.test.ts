import { describe, expect, it } from "vitest";
import type { Script } from "../shared/ipc";
import { scriptsByNumber } from "./script-numbers";

const card = (number: number, title: string) => ({ id: `s${number}`, number, title }) as Script;
const board = [
  card(1, "Trà sáng"),
  card(4, "Quà Tết"),
  card(7, "Chồng cấm trà"),
  card(3, "Ấm mới"),
];

describe("tools find scripts by their own number", () => {
  it("finds a script by its number, not by where it sits on the board", () => {
    expect(scriptsByNumber(board, [7, 3]).map((s) => s.title)).toEqual(["Chồng cấm trà", "Ấm mới"]);
  });

  it("refuses a number that does not exist and names the closest scripts instead of guessing", () => {
    expect(() => scriptsByNumber(board, [2])).toThrow(
      /Không có kịch bản #2.*#1 Trà sáng; #3 Ấm mới; #4 Quà Tết/,
    );
  });
});
