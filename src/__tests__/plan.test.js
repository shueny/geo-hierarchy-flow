import { describe, expect, it } from "vitest";
import { areasOf, floorKey, floorsOf, PLAN_SITES, seedPlan } from "../plan/planData";
import {
  addPart, alignRow, contains, countChanges, EMPTY_PLAN, freeSpot, moveItems, placeRack, rackBox, rackError, rectFrom, removeItems, setZone, turnRack, units, zoneError,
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
  it("snaps a drag in any direction", () => expect(rectFrom({ x: 1009, y: 410 }, { x: 716, y: 46 })).toEqual({ x: 720, y: 48, w: 288, h: 360 }));
  it("refuses what can't be an area", () => {
    expect(setZone(seed, n, r(18, 2, 0.6, 3)).error).toBe("plan.tooSmall");
    expect(setZone(seed, n, r(18, -1, 3, 3)).error).toBe("plan.outside");
    expect(setZone(seed, n, r(24, 1.2, 6, 3)).error).toBe("plan.onRoom");
    expect(setZone(seed, n, r(15, 1.2, 6, 3)).error).toBe("plan.onZone");
  });
  it("may replace its own range, and returns racks left outside", () => {
    const out = setZone(seed, a, r(2.4, 1.2, 14.4, 3));
    expect(out.returned).toBe(6);
    expect(a.rackIds.filter((id) => out.plan.racks[id])).toHaveLength(6);
    expect(Object.keys(seed.racks)).toHaveLength(16); // the old plan is untouched
  });
});

describe("racks", () => {
  const plan = setZone(seed, n, r(18, 1.2, 7.2, 9)).plan;
  it("need a range, their own area and free floor", () => {
    expect(placeRack(seed, n, n.rackIds[0], r(18, 2, 0, 0)).error).toBe("plan.noZone");
    expect(placeRack(plan, n, n.rackIds[0], r(5, 9, 0, 0)).error).toBe("plan.outOfZone");
    expect(placeRack(seed, b, b.rackIds[5], r(4.8, 13.2, 0, 0)).error).toBe("plan.onRack");
    const beside = setZone(EMPTY_PLAN, n, r(6, 9, 6, 6)).plan;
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
    expect(moveItems(seed, { [x]: at(x, -0.6), [y]: at(y, -0.6) }, areaOf).plan.racks[x].x).toBe(units(4.2));
    expect(moveItems(seed, { [x]: at(x, -0.6), [y]: at(y, -9) }, areaOf).error).toBe("plan.outOfZone");
  });
  it("align to the highest, turn, and leave the plan", () => {
    const [x, , , w] = b.rackIds;
    const low = moveItems(seed, { [w]: { x: units(12), y: units(15) } }, areaOf).plan;
    expect(alignRow(low, [x, w], areaOf).plan.racks[w].y).toBe(seed.racks[x].y);
    expect(turnRack(low, b, w).plan.racks[w].rot).toBe(1);
    expect(turnRack(seed, b, x).error).toBe("plan.onRack");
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
