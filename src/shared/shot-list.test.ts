import { describe, expect, it } from "vitest";
import type { MaterialOffer, OfferedPicture, OfferedScene } from "./material-offer";
import {
  readShotList,
  rulesShotList,
  type ShotListAnswer,
  shotListAnswer,
  shotListErrors,
} from "./shot-list";
import { answer, CTX } from "./shot-list.fixture";
import { onScreenCast, type PlanContext, rulesPlan } from "./shot-plan";

const NO_MOTION = { motion: false };

function changed(edit: (a: ShotListAnswer) => void): ShotListAnswer {
  const a = answer();
  edit(a);
  return a;
}

const errorsOf = (a: ShotListAnswer, caps = NO_MOTION) => readShotList(a, CTX, caps).errors;

describe("readShotList", () => {
  it("accepts a list that keeps every rule, with speak read as lip-sync", () => {
    const { list, errors } = readShotList(answer(), CTX, NO_MOTION);
    expect(errors).toEqual([]);
    expect(list.routes.map((r) => r.route)).toEqual([
      "lip-sync",
      "still-move",
      "lip-sync",
      "still-move",
      "lip-sync",
    ]);
    expect(list.pictures.map((p) => p.people)).toEqual([["a", "b"], ["a"], ["b", "a"], []]);
    expect(list.pictures[2]?.characterId).toBe("b");
    expect(list.pictures[3]).toMatchObject({ products: ["p"], productSize: null });
    expect(list.routes[0]?.motion).toBe("nods slightly");
  });

  it("checks pictures: ids, kinds, names, the master first", () => {
    expect(
      errorsOf(
        changed((a) => {
          const p = a.pictures as NonNullable<ShotListAnswer["pictures"]>;
          (p[1] as { id: string }).id = "master";
        }),
      ).join(" "),
    ).toMatch(/ids must be unique/);
    expect(
      errorsOf(changed((a) => ((a.pictures?.[3] as { kind: string }).kind = "poster"))).join(" "),
    ).toMatch(/kind must be one of/);
    expect(
      errorsOf(
        changed((a) => ((a.pictures?.[2] as { people: string[] }).people = ["Ba", "Cô"])),
      ).join(" "),
    ).toMatch(/"Cô" is not in the cast/);
    expect(errorsOf(changed((a) => a.pictures?.reverse())).join(" ")).toMatch(
      /first picture is the master/,
    );
  });

  it("checks routes against shots and pictures", () => {
    const shot = (a: ShotListAnswer, i: number) =>
      (a.shots as NonNullable<ShotListAnswer["shots"]>)[i] as Record<string, unknown>;
    expect(errorsOf(changed((a) => (shot(a, 0).picture = "nope"))).join(" ")).toMatch(
      /picture "nope" does not exist/,
    );
    expect(errorsOf(changed((a) => (shot(a, 0).route = "still-move"))).join(" ")).toMatch(
      /speaker shot uses the speak route/,
    );
    expect(errorsOf(changed((a) => (shot(a, 0).picture = "ba-ots"))).join(" ")).toMatch(
      /character picture of the person on screen/,
    );
    expect(errorsOf(changed((a) => (shot(a, 1).route = "speak"))).join(" ")).toMatch(
      /only speaker and listener shots use the speak route/,
    );
    expect(errorsOf(changed((a) => (shot(a, 3).picture = "master"))).join(" ")).toMatch(
      /a product shot starts from a picture that lists "Trà Hoa Sen"/,
    );
    expect(errorsOf(changed((a) => (shot(a, 1).route = "product"))).join(" ")).toMatch(
      /route must be one of speak, motion, still-move/,
    );
    expect(errorsOf(changed((a) => (shot(a, 3).picture = null))).join(" ")).toMatch(
      /name the picture it starts from/,
    );
  });

  it("drops a picture no shot starts from only when every shot has its picture", () => {
    const leftover = {
      id: "spare",
      kind: "character",
      character: "Ba",
      people: ["Ba"],
      framing: "close",
      description: "Ba smiles.",
    };
    const extra = readShotList(
      changed((a) => a.pictures?.splice(2, 0, leftover)),
      CTX,
      NO_MOTION,
    );
    expect(extra.errors).toEqual([]);
    expect(extra.list.pictures.map((p) => p.id)).toEqual(["master", "an", "ba-ots", "tea"]);
    expect(extra.repaired).toEqual(['Picture "spare": no shot starts from it; removed.']);

    const dangling = readShotList(
      changed((a) => {
        a.pictures?.push(leftover);
        ((a.shots as Record<string, unknown>[])[2] as Record<string, unknown>).picture = "spar";
      }),
      CTX,
      NO_MOTION,
    );
    expect(dangling.repaired).toEqual([]);
    expect(dangling.errors.join(" ")).toMatch(/"spare": no shot starts from it/);
  });

  it("refuses motion when the recipe has none, and needs its text when it has", () => {
    const motion = changed((a) => {
      const s = (a.shots as Record<string, unknown>[])[1] as Record<string, unknown>;
      s.route = "motion";
    });
    expect(errorsOf(motion).join(" ")).toMatch(/motion route is not available/);
    expect(errorsOf(motion, { motion: true }).join(" ")).toMatch(/says what moves/);
    const withText = changed((a) => {
      const s = (a.shots as Record<string, unknown>[])[1] as Record<string, unknown>;
      s.route = "motion";
      s.motion = "Leaves sway; the camera pushes in slowly.";
    });
    expect(errorsOf(withText, { motion: true })).toEqual([]);
  });

  it("draws a product only in a picture that lists it, and never in the master", () => {
    const picture = (a: ShotListAnswer, i: number) =>
      (a.pictures as NonNullable<ShotListAnswer["pictures"]>)[i] as Record<string, unknown>;
    const listItThere = /drawn only in a picture that lists it in `products`/;
    expect(
      errorsOf(changed((a) => (picture(a, 1).description = "An holds Trà Hoa Sen up."))).join(" "),
    ).toMatch(listItThere);
    expect(
      errorsOf(
        changed((a) => {
          picture(a, 1).description = "An holds Trà Hoa Sen up.";
          picture(a, 1).products = ["Trà Hoa Sen"];
        }),
      ),
    ).toEqual([]);
    expect(
      errorsOf(changed((a) => (picture(a, 0).description = "A pouch of tea on the table."))).join(
        " ",
      ),
    ).toMatch(listItThere);
    expect(
      errorsOf(
        changed(
          (a) => (picture(a, 0).description = "An and Ba at the table. No packaging anywhere."),
        ),
      ),
    ).toEqual([]);
    expect(errorsOf(changed((a) => (picture(a, 3).framing = "close on the label")))).toEqual([]);
    expect(errorsOf(changed((a) => (picture(a, 0).products = ["Trà Hoa Sen"]))).join(" ")).toMatch(
      /the master .* never lists a product/,
    );
    expect(errorsOf(changed((a) => (picture(a, 3).products = ["Trà Xanh"]))).join(" ")).toMatch(
      /"Trà Xanh" is not a product of this script/,
    );
    expect(
      errorsOf(
        changed(
          (a) =>
            (((a.shots as Record<string, unknown>[])[0] as Record<string, unknown>).motion =
              "holds up the Trà Hoa Sen box"),
        ),
      ).join(" "),
    ).toMatch(/Shot 1: "Trà Hoa Sen" is drawn only in a picture that lists it/);
  });

  it("keeps the size the script asks for only on a picture that shows a product", () => {
    const sized = (size: string, at = 3) =>
      changed((a) => {
        ((a.pictures as Record<string, unknown>[])[at] as Record<string, unknown>).product_size =
          size;
      });
    const big = "as large as a house, towering over the train seats";
    expect(readShotList(sized(big), CTX, NO_MOTION).list.pictures[3]?.productSize).toBe(big);
    expect(readShotList(sized(big, 1), CTX, NO_MOTION).list.pictures[1]?.productSize).toBeNull();
    expect(errorsOf(sized(Array.from({ length: 31 }, () => "huge").join(" "))).join(" ")).toMatch(
      /at most 30 words/,
    );
  });
});

describe("rulesShotList", () => {
  it("gives the rules plan a master and one picture per person", () => {
    const list = rulesShotList(CTX);
    expect(list.pictures.map((p) => [p.kind, p.characterId])).toEqual([
      ["master", null],
      ["character", "a"],
      ["character", "b"],
    ]);
    expect(list.routes.every((r) => r.route === "lip-sync")).toBe(true);
    expect(list.pictures[1]?.description).toMatch(
      /An is seated on the left of the scene, turned toward the right edge/,
    );
    expect(shotListErrors(list, CTX, NO_MOTION)).toEqual([]);
  });

  it("derives pictures for a plan with wide, listener, detail and product shots", () => {
    const { list: read } = readShotList(answer(), CTX, NO_MOTION);
    const plan = {
      ...read.shots,
      shots: read.shots.shots.map((s, i) =>
        i === 2 ? { ...s, kind: "listener" as const, characterId: "a" } : s,
      ),
    };
    const list = rulesShotList(CTX, plan);
    expect(list.routes.map((r) => [r.route, r.picture])).toEqual([
      ["lip-sync", "char-1"],
      ["still-move", "master"],
      ["still-move", "char-1"],
      ["still-move", "product-4"],
      ["lip-sync", "char-1"],
    ]);
    const product = list.pictures.find((p) => p.id === "product-4");
    expect(product).toMatchObject({ kind: "action", products: ["p"], productSize: null });
    expect(product?.description).toMatch(/Trà Hoa Sen/);
    expect(shotListErrors(list, CTX, NO_MOTION)).toEqual([]);
  });

  it("gives a product shot without a place its own picture of the product", () => {
    const noPlace = { ...CTX, hasPlace: false };
    const { list: read } = readShotList(answer(), CTX, NO_MOTION);
    const plan = {
      ...read.shots,
      shots: read.shots.shots.map((s, i) =>
        i === 1 ? { ...s, kind: "listener" as const, characterId: "b" } : s,
      ),
    };
    const list = rulesShotList(noPlace, plan);
    expect(list.routes[3]).toEqual({ route: "still-move", picture: "product-4", motion: "" });
    expect(list.pictures.some((p) => p.kind === "master")).toBe(false);
    expect(shotListErrors(list, noPlace, NO_MOTION)).toEqual([]);
  });

  it("keeps the problems of a refused plan", () => {
    expect(rulesShotList(CTX, rulesPlan(CTX, ["x"])).shots.problems).toEqual(["x"]);
  });
});

describe("a narrator who is never on screen", () => {
  const narrated: PlanContext = {
    ...CTX,
    lines: CTX.lines.map((l) => ({ ...l, characterId: "a", speaker: "An" })),
    cast: [],
  };

  it("puts nobody on screen in the formats whose speaker is unseen", () => {
    expect(onScreenCast(CTX.lines, "narrated")).toEqual([]);
    expect(onScreenCast(CTX.lines, "faceless")).toEqual([]);
    expect(onScreenCast(CTX.lines, "dialogue")).toEqual(["a", "b"]);
    expect(onScreenCast(CTX.lines, undefined)).toEqual(["a", "b"]);
  });

  it("falls back to pictures of the place and details, never a lip-synced shot", () => {
    const list = rulesShotList(narrated);
    expect(list.shots.seats).toEqual([]);
    expect(list.shots.shots.map((s) => s.kind)).toEqual(["wide", "detail", "wide"]);
    expect(list.routes.some((r) => r.route === "lip-sync")).toBe(false);
    expect(list.pictures.every((p) => p.people.length === 0)).toBe(true);
    const again = readShotList(shotListAnswer(list, narrated) as ShotListAnswer, narrated, {
      motion: true,
    });
    expect(again.errors).toEqual([]);
  });

  it("draws one detail picture for the fallback's detail shots that show nothing of their own", () => {
    const sixLines: PlanContext = {
      ...narrated,
      lines: Array.from({ length: 6 }, (_, i) => ({
        characterId: "a",
        speaker: "An",
        text: `Câu số ${i + 1} của người kể chuyện.`,
      })),
    };
    const list = rulesShotList(sixLines);
    const details = list.shots.shots.flatMap((s, i) =>
      s.kind === "detail" ? [list.routes[i]?.picture] : [],
    );
    expect(details).toHaveLength(3);
    expect(new Set(details).size).toBe(1);
    expect(list.pictures.filter((p) => p.kind === "action")).toHaveLength(1);
    const again = readShotList(shotListAnswer(list, sixLines) as ShotListAnswer, sixLines, {
      motion: true,
    });
    expect(again.errors).toEqual([]);
  });

  it("refuses a director's speaker shot", () => {
    const told = readShotList(answer(), narrated, NO_MOTION);
    expect(told.errors.join(" ")).toMatch(/"An" is not in the cast/);
  });
});

const SCENE: OfferedScene = {
  key: "scene-1",
  framing: "Wide shot at eye level, the whole courtyard",
  description: "An and Ba sit at the stone table under the ivy.",
  people: ["a", "b"],
  seats: [
    {
      characterId: "a",
      side: "left",
      looks: "frame_right",
      behind: "a stone wall with ivy",
      ambient: "ivy stirs",
    },
    { characterId: "b", side: "right", looks: "frame_left", behind: "a red wooden door" },
  ],
  props: [
    { name: "Teapot", where: "on the stone table" },
    { name: "bamboo tray", where: "under the cups" },
  ],
};

const OFFERED: OfferedPicture[] = [
  {
    alias: "k1",
    key: "key-an",
    kind: "character",
    characterId: "a",
    people: ["a"],
    framing: "medium close-up",
    description: "An sits on the left, looking right.",
  },
  {
    alias: "k2",
    key: "key-steam",
    kind: "action",
    characterId: null,
    people: [],
    framing: "close, from slightly above",
    description: "Steam rises from a cup on the stone table.",
    clip: { seconds: 3, motion: "Steam curls up; the camera holds." },
  },
  {
    alias: "k3",
    key: "key-ba",
    kind: "character",
    characterId: "b",
    people: ["b"],
    framing: "medium close-up",
    description: "Ba sits on the right, looking left.",
  },
];

const OFFER: MaterialOffer = { scene: SCENE, pictures: OFFERED };
const MOTION = { motion: true };

const startingFrom = (
  pictures: Record<number, string>,
  extra: (a: ShotListAnswer) => void = () => {},
) =>
  changed((a) => {
    const shots = a.shots as Record<string, unknown>[];
    for (const [i, id] of Object.entries(pictures))
      (shots[Number(i)] as Record<string, unknown>).picture = id;
    extra(a);
  });

describe("readShotList with the series' material", () => {
  it("adds an existing picture a shot names, with the key of the item it stands for", () => {
    const read = readShotList(startingFrom({ 2: "k3" }), CTX, NO_MOTION, OFFER);
    expect(read.errors).toEqual([]);
    expect(read.list.pictures.find((p) => p.id === "k3")).toEqual({
      id: "k3",
      kind: "character",
      characterId: "b",
      people: ["b"],
      products: [],
      productSize: null,
      framing: "medium close-up",
      description: "Ba sits on the right, looking left.",
      material: "key-ba",
    });
    expect(read.list.pictures.filter((p) => p.id === "k3")).toHaveLength(1);
    const unknown = readShotList(startingFrom({ 2: "k9" }), CTX, NO_MOTION, OFFER);
    expect(unknown.errors.join(" ")).toMatch(/picture "k9" does not exist/);
  });

  it("opens on a new picture: an opening shot from an existing one gets a copy without its key", () => {
    const read = readShotList(startingFrom({ 0: "k1" }), CTX, NO_MOTION, OFFER);
    expect(read.errors).toEqual([]);
    expect(read.list.routes[0]?.picture).toBe("k1-new");
    const copy = read.list.pictures.find((p) => p.id === "k1-new");
    expect(copy).toMatchObject({ kind: "character", characterId: "a", framing: "medium close-up" });
    expect(copy?.material).toBeUndefined();
    expect(read.list.pictures.some((p) => p.id === "k1")).toBe(false);
    expect(read.repaired[0]).toMatch(/^Shot 1: the first shot starts from a new picture/);
  });

  it("keeps at most half the shots on existing pictures, those with a moving clip first", () => {
    const read = readShotList(
      startingFrom({ 1: "k2", 2: "k3", 4: "k1" }, (a) => {
        const wide = (a.shots as Record<string, unknown>[])[1] as Record<string, unknown>;
        wide.route = "motion";
        wide.motion = null;
      }),
      CTX,
      MOTION,
      OFFER,
    );
    expect(read.errors).toEqual([]);
    expect(read.list.routes.map((r) => r.picture)).toEqual(["an", "k2", "k3", "tea", "k1-new"]);
    expect(read.list.routes[1]?.motion).toBe("Steam curls up; the camera holds.");
    expect(read.list.pictures.find((p) => p.id === "k2")?.material).toBe("key-steam");
    expect(read.repaired.join(" ")).toMatch(/Shot 5: at most half/);
  });

  it("counts shots from the scene's master toward the half, and keeps the master as the scene", () => {
    const read = readShotList(
      startingFrom({ 1: "k2", 2: "k3", 4: "master" }, (a) => {
        const last = (a.shots as Record<string, unknown>[])[4] as Record<string, unknown>;
        Object.assign(last, { type: "wide", character: null, framing: null, route: "still-move" });
      }),
      CTX,
      NO_MOTION,
      OFFER,
    );
    expect(read.errors).toEqual([]);
    expect(read.list.routes.map((r) => r.picture)).toEqual(["an", "k2", "k3", "tea", "master-new"]);
    expect(read.list.pictures[0]).toMatchObject({
      id: "master",
      kind: "master",
      material: "scene-1",
    });
    expect(read.list.pictures.find((p) => p.id === "master-new")).toMatchObject({
      kind: "action",
      description: SCENE.description,
    });
    expect(read.list.pictures.find((p) => p.id === "master-new")?.material).toBeUndefined();
    expect(read.repaired.join(" ")).toMatch(/Shot 5: at most half/);
  });

  it("keeps the master's shot over another existing picture when the master has a moving clip", () => {
    const clip = { seconds: 4, motion: "Ivy stirs; the camera drifts in." };
    const read = readShotList(startingFrom({ 2: "k3", 4: "k1" }), CTX, NO_MOTION, {
      scene: { ...SCENE, clip },
      pictures: OFFERED,
    });
    expect(read.errors).toEqual([]);
    expect(read.list.routes.map((r) => r.picture)).toEqual(["an", "master", "k3", "tea", "k1-new"]);
  });

  it("stages inside the scene: its master, seats and props, plus a prop the script adds", () => {
    const read = readShotList(
      changed((a) => a.props?.push({ name: "fan", where: "in Ba's hand" })),
      CTX,
      NO_MOTION,
      { scene: SCENE, pictures: [] },
    );
    expect(read.errors).toEqual([]);
    expect(read.list.pictures[0]).toEqual({
      id: "master",
      kind: "master",
      characterId: null,
      people: ["a", "b"],
      products: [],
      productSize: null,
      framing: SCENE.framing,
      description: SCENE.description,
      material: "scene-1",
    });
    expect(read.list.shots.seats.map((s) => [s.behind, s.ambient])).toEqual([
      ["a stone wall with ivy", "ivy stirs"],
      ["a red wooden door", undefined],
    ]);
    expect(read.list.shots.props.map((p) => p.name)).toEqual(["Teapot", "bamboo tray", "fan"]);
  });

  it("a wide shot from the master with no motion replays the master's own clip", () => {
    const stillWide = changed((a) => {
      const wide = (a.shots as Record<string, unknown>[])[1] as Record<string, unknown>;
      wide.route = "motion";
      wide.motion = null;
    });
    const clip = { seconds: 4, motion: "Ivy stirs; the camera drifts in." };
    const read = readShotList(stillWide, CTX, MOTION, { scene: { ...SCENE, clip }, pictures: [] });
    expect(read.errors).toEqual([]);
    expect(read.list.routes[1]).toMatchObject({ picture: "master", motion: clip.motion });
    const noClip = readShotList(stillWide, CTX, MOTION, { scene: SCENE, pictures: [] });
    expect(noClip.errors.join(" ")).toMatch(/says what moves/);
  });

  it("without an offer reads the director's own scene and keys nothing", () => {
    const read = readShotList(answer(), CTX, NO_MOTION);
    expect(read.list.pictures.some((p) => "material" in p)).toBe(false);
    expect(read.list.shots.props).toEqual([{ name: "teapot", where: "centre of the table" }]);
    expect(read.repaired).toEqual([]);
  });

  it("the rules-only list uses the scene's master, seats and props", () => {
    const list = rulesShotList(CTX, rulesPlan(CTX), SCENE);
    expect(list.pictures[0]).toMatchObject({ kind: "master", material: "scene-1" });
    expect(list.pictures[0]?.description).toBe(SCENE.description);
    expect(list.pictures[1]?.description).toMatch(/Behind An: a stone wall with ivy\./);
    expect(list.shots.props.map((p) => p.name)).toEqual(["Teapot", "bamboo tray"]);
    expect(shotListErrors(list, CTX, NO_MOTION)).toEqual([]);
  });
});
