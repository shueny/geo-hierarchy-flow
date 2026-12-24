import { describe, expect, it } from "vitest";
import { areasOf, floorKey, floorsOf, PLAN_SITES, seedPlan, upgradePlan } from "../plan/planData";
import {
  addGroup, addPart, alignRow, cellOf, contains, countChanges, DEMO_FLOOR, EMPTY_PLAN, freeSpot, gridCount, moveItems, nextName, placeRack, rackBox, rackError, rectFrom, removeItems, setFloor,
  setZone, sizePart, turnRack, units, updateGroup, zoneError,
} from "../plan/planMath";

const site = PLAN_SITES[0];
const areas = areasOf(site, "1F");
const [a, b, n] = areas;
const areaOf = (id) => areas.find((x) => x.rackIds.includes(id));
const seed = seedPlan("TPE1/1F");
const r = (x, y, w, h) => ({ x: units(x), y: units(y), w: units(w), h: units(h) });

describe("demo plans", () => {
  it("start valid on every floor", () => {
    PLAN_SITES.forEach((s) => floorsOf(s).forEach((f) => {
      const plan = seedPlan(floorKey(s.id, f));
      const list = areasOf(s, f);
      Object.entries(plan.zones).forEach(([id, z]) => expect(zoneError(plan, id, z), id).toBeNull());
      Object.entries(plan.racks).forEach(([id, at]) => expect(rackError(plan, list.find((x) => x.rackIds.includes(id)), id, at), id).toBeNull());
    }));
  });
});

describe("marking a range", () => {
  it("snaps a drag in any direction", () => expect(rectFrom(seed, { x: 1009, y: 410 }, { x: 716, y: 46 })).toEqual({ x: 720, y: 48, w: 288, h: 360 }));
  it("refuses what can't be an area", () => {
    expect(setZone(seed, n, r(18, 2, 0.6, 3)).error).toBe("plan.tooSmall");
    expect(setZone(seed, n, r(18, -1, 3, 3)).error).toBe("plan.outside");
    expect(setZone(seed, n, r(24, 1.2, 6, 3)).error).toBe("plan.onRoom");
    expect(setZone(seed, n, r(15, 1.2, 6, 3)).error).toBe("plan.onZone");
  });
  it("may replace its own range, and returns racks left outside", () => {
    const out = setZone(seed, a, r(2.4, 1.2, 14.4, 3.6));
    expect(out.returned).toBe(6);
    expect(out.plan.groups.map((g) => g.name)).toEqual(["B"]); // half a group is no group
    expect(a.rackIds.filter((id) => out.plan.racks[id])).toHaveLength(6);
    expect(Object.keys(seed.racks)).toHaveLength(16); // the old plan is untouched
  });
});

describe("racks", () => {
  const plan = setZone(seed, n, r(18, 1.2, 7.2, 9)).plan;
  it("need a range, their own area and free floor", () => {
    expect(placeRack(seed, n, n.rackIds[0], r(18, 2, 0, 0)).error).toBe("plan.noZone");
    expect(placeRack(plan, n, n.rackIds[0], r(5, 9, 0, 0)).error).toBe("plan.outOfZone");
    const beside = setZone({ ...EMPTY_PLAN, floor: DEMO_FLOOR }, n, r(6, 9, 6, 6)).plan;
    expect(placeRack(beside, n, n.rackIds[0], r(8.1, 10.2, 0, 0)).error).toBe("plan.blocked"); // the column on axis 2-B
  });
  it("find free spots one after another", () => {
    let p = plan;
    n.rackIds.forEach((id) => { p = placeRack(p, n, id, freeSpot(p, n, id)).plan; });
    n.rackIds.forEach((id) => expect(contains(p.zones[n.id], rackBox(p.racks[id]))).toBe(true));
    expect(new Set(n.rackIds.map((id) => p.racks[id].x)).size).toBe(3);
  });
  it("move together or not at all", () => {
    const [x, y] = b.rackIds;
    const at = (id, dx) => ({ x: seed.racks[id].x + units(dx), y: seed.racks[id].y });
    expect(moveItems(seed, { [x]: at(x, 2.4), [y]: at(y, 2.4) }, areaOf).plan.racks[x].x).toBe(units(7.2));
    expect(moveItems(seed, { [x]: at(x, 2.4), [y]: at(y, -9) }, areaOf).error).toBe("plan.outOfZone");
  });
  it("align to the highest, turn, and leave the plan", () => {
    const [x, y] = b.rackIds;
    const loose = moveItems(seed, { [x]: { x: units(12), y: units(12.6) }, [y]: { x: units(13.8), y: units(15) } }, areaOf).plan;
    expect(alignRow(loose, [x, y], areaOf).plan.racks[y].y).toBe(units(12.6));
    expect(turnRack(loose, b, y).plan.racks[y].rot).toBe(1);
    expect(turnRack(seed, b, x).plan.racks[x].rot).toBe(2); // in a group: front and back swap
    expect(removeItems(seed, [x, "p1"])).toMatchObject({ parts: [{ id: "p2" }, { id: "p3" }] });
  });
  it("can't be buried under a new column", () => {
    const { x, y } = seed.racks[a.rackIds[0]];
    expect(addPart(seed, "c", "column", { x: x + 12, y: y + 12 }, areaOf).error).toBe("plan.blocked");
  });
});

it("counts changed zones, racks and parts", () => {
  const zoned = setZone(seed, n, r(18, 1.2, 7.2, 9)).plan;
  expect(countChanges(seed, seed)).toBe(0);
  expect(countChanges(seed, zoned)).toBe(1);
  expect(countChanges(seed, removeItems(zoned, ["p1", a.rackIds[0]]))).toBe(3);
});

describe("rack groups", () => {
  const nr = (plan, id) => { const c = cellOf(plan, id); return c && `${c.group.name}${c.number}`; };
  it("number their cells left to right, then the next row", () => {
    expect([1, 6, 7, 12].map((i) => nr(seed, a.rackIds[i - 1]))).toEqual(["A1", "A6", "A9", "A14"]);
  });
  it("keep every other number when a rack moves to any cell", () => {
    const { x, y } = seed.racks[a.rackIds[0]];
    const moved = moveItems(seed, { [a.rackIds[0]]: { x: x + units(4.2) + 5, y: y + 9 } }, areaOf).plan; // roughly over cell 8
    expect(nr(moved, a.rackIds[0])).toBe("A8");
    expect(a.rackIds.slice(1).map((id) => nr(moved, id))).toEqual(a.rackIds.slice(1).map((id) => nr(seed, id)));
  });
  it("insert: the racks from that cell on move one to the right", () => {
    const [r1, r2, r3, r4, r5, r6] = b.rackIds; // B1–B4 stand, B5–B8 are empty
    const cell = (k) => ({ x: units(4.8 + 0.6 * (k - 1)), y: units(13.2) });
    const front = placeRack(seed, b, r6, cell(1));
    expect(front.pushed).toBe(4);
    expect([r6, r1, r2, r3, r4].map((id) => nr(front.plan, id))).toEqual(["B1", "B2", "B3", "B4", "B5"]);
    const back = placeRack(front.plan, b, r4, cell(2)); // from B5 to B2: only the ones between move
    expect([r6, r4, r1, r2, r3].map((id) => nr(back.plan, id))).toEqual(["B1", "B2", "B3", "B4", "B5"]);
    const gap = placeRack(seed, b, r5, cell(6)).plan; // B5 stays empty and takes up the push
    expect(nr(placeRack(gap, b, r6, cell(1)).plan, r5)).toBe("B6");
  });
  it("don't push a rack out of its row", () => {
    const short = updateGroup(seed, "g2", { cols: 4 }, areaOf).plan;
    expect(placeRack(short, b, b.rackIds[4], { x: units(4.8), y: units(13.2) }).error).toBe("plan.noRoomRight");
  });
  it("take their racks along, or stay", () => {
    const g = seed.groups[1];
    const moved = moveItems(seed, { g2: { x: g.x + units(1.2), y: g.y } }, areaOf).plan;
    expect(moved.racks[b.rackIds[0]].x).toBe(seed.racks[b.rackIds[0]].x + units(1.2));
    expect(nr(moved, b.rackIds[0])).toBe("B1");
    expect(moveItems(seed, { g2: { x: units(20), y: g.y } }, areaOf).error).toBe("plan.groupOutside");
  });
  it("rename every number at once, but never to a name in use", () => {
    expect(nr(updateGroup(seed, "g1", { name: "D" }, areaOf).plan, a.rackIds[0])).toBe("D1");
    expect(updateGroup(seed, "g1", { name: "B" }, areaOf).error).toBe("plan.sameName");
    expect(nextName(seed)).toBe("C");
    expect(nextName({ groups: Array.from({ length: 26 }, (_, i) => ({ name: String.fromCharCode(65 + i) })) })).toBe("AA");
  });
  it("are drawn as whole cells", () => {
    const zoned = setZone(seed, n, r(18, 1.2, 7.2, 9)).plan;
    expect(addGroup(zoned, "g3", n, r(18.6, 2.4, 3, 3), areaOf).plan.groups[2]).toMatchObject({ name: "C", cols: 5, rows: 2 });
    expect(addGroup(zoned, "g3", n, r(18.6, 2.4, 3, 0.6), areaOf).error).toBe("plan.groupTooSmall");
  });
  it("don't let a rack straddle their edge, but leave the floor around them free", () => {
    expect(rackError(seed, b, b.rackIds[5], { x: units(9.3), y: units(13.2), rot: 0 })).toBe("plan.offCell");
    expect(placeRack(seed, b, b.rackIds[5], r(12, 13.2, 0, 0)).plan).toBeTruthy();
  });
});

describe("floor settings", () => {
  it("resize an empty room, but not under what stands in it", () => {
    expect(setFloor(EMPTY_PLAN, { w: units(12) }).plan.floor.w).toBe(480);
    const zoned = setZone(EMPTY_PLAN, n, r(0, 0, 6, 3)).plan;
    expect(setFloor(zoned, { w: units(3) }).error).toBe("plan.wontFit");
    expect(setFloor(EMPTY_PLAN, { grid: NaN }).error).toBe("plan.badGrid");
  });
  it("a new grid moves nothing", () => expect(setFloor(seed, { grid: units(0.3) }).plan.racks).toEqual(seed.racks));
  it("plans saved before this still open", () => {
    const old = upgradePlan("TPE1/1F", { zones: {}, racks: {}, parts: [] });
    expect(old.floor).toEqual(DEMO_FLOOR);
    expect(old.groups).toEqual([]);
  });
});

describe("grid count", () => {
  const count = (w, h, grid) => { const { cols, rows } = gridCount({ w: units(w), h: units(h), grid: units(grid) }); return [cols, rows]; };
  it("is metres ÷ cell size, rounded up", () => {
    expect(count(6, 6, 0.6)).toEqual([10, 10]);
    expect(count(6.1, 6, 0.6)).toEqual([11, 10]);
    expect(count(33.6, 21.6, 0.6)).toEqual([56, 36]);
    expect(count(10, 7, 0.8)).toEqual([13, 9]);
  });
  it("lets a range reach the wall through a partial last cell", () => {
    const plan = { ...EMPTY_PLAN, floor: { w: units(6.1), h: units(6), grid: units(0.6) } };
    expect(rectFrom(plan, { x: 0, y: 0 }, { x: units(6.09), y: units(3) })).toEqual({ x: 0, y: 0, w: units(6.1), h: units(3) });
  });
});

it("a column takes any size that fits and blocks no rack", () => {
  const plan = addPart(seed, "c", "column", { x: units(20), y: units(14) }, areaOf).plan;
  const sized = sizePart(plan, "c", { w: units(0.45), h: units(0.9) }, areaOf).plan.parts.at(-1);
  expect([sized.w, sized.h]).toEqual([units(0.45), units(0.9)]);
  expect(sizePart(plan, "c", { w: 0 }, areaOf).error).toBe("plan.badPart");
  expect(sizePart(plan, "c", { w: units(20) }, areaOf).error).toBe("plan.partOutside");
  const near = addPart(seed, "d", "column", { x: units(11.1), y: units(13.5) }, areaOf).plan; // right of group B
  const stood = placeRack(near, b, b.rackIds[4], { x: units(12), y: units(13.2) }).plan;
  expect(sizePart(stood, "d", { w: units(1.8) }, areaOf).error).toBe("plan.blocked");
});
