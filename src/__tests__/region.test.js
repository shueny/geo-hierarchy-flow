import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Raycaster, Vector3 } from "three";
import { rayToLngLat, surfacePoint } from "../components/globeMath";
import { countMoved, parsePlacements } from "../placement/placements";
import { clusterPoints, labelSides } from "../markers/markerLayout";
import { ALL_SITES, COUNTRIES, UNPLACED_SITES, spaceUsed } from "../data/sites";
import { countryRegions, placeAt, pointInside, regionsAt, regionsInAddress } from "../region/regionData";
import { fitRegions, inRings, labelPoint } from "../region/regionMath";

const read = (f) => JSON.parse(readFileSync(new URL(`../../public/maps/${f}.json`, import.meta.url)));
const maps = { world: read("world-states"), tw: read("tw-counties") };
const names = (countryId, lng, lat) => regionsAt(maps, { countryId, lng, lat }).map((r) => r.name.zh);

describe("locating coordinates without a network", () => {
  it("names Taiwan's counties, and stops there", () => {
    expect(names("TW", 121.588, 25.083)).toEqual(["台北市"]);
    expect(names("TW", 121.391, 25.078)).toEqual(["新北市"]);
  });
  it("falls back to the nearest region where the simplified coast misses the point", () => {
    expect(regionsAt(maps, { countryId: "US", lng: -73.98, lat: 40.78 })[0].name.en).toMatch(/New York|New Jersey/);
  });
  it("gives up on open sea", () => expect(names("TW", 125, 20)).toEqual([]));
  it("locates every demo site", () => {
    ALL_SITES.forEach((s) => expect(regionsAt(maps, s).length, s.id).toBeGreaterThan(0));
  });
});

describe("region shapes", () => {
  it("has regions for every country", () => {
    COUNTRIES.forEach((c) => expect(countryRegions(maps, c.id).length, c.id).toBeGreaterThan(0));
    expect(countryRegions(maps, "TW")).toHaveLength(22);
    expect(countryRegions(maps, "DE")).toHaveLength(16);
  });
  it("puts New Taipei's label inside New Taipei, not on Taipei", () => {
    const fit = fitRegions(countryRegions(maps, "TW"), 11, 7);
    const ntpc = fit.regions.find((r) => r.feature.name.zh === "新北市");
    const p = labelPoint(ntpc.polygons);
    expect(ntpc.polygons.some((rings) => inRings(p, rings))).toBe(true);
  });
});

describe("dropping a site", () => {
  it("knows country and regions anywhere on earth", () => {
    expect(placeAt(maps, 2.35, 48.86)).toMatchObject({ countryId: "FR", regions: [{ name: { en: "Île-de-France" } }] });
    expect(placeAt(maps, 121.391, 25.078).regions.map((r) => r.name.zh)).toEqual(["新北市"]);
    expect(placeAt(maps, 44.06, 9.56).countryId).toBe("Somaliland"); // no ISO code
    expect(placeAt(maps, -30, 30)).toEqual({ countryId: null, regions: [] });
  });
  it("turns a plan position back into the same coordinates, also across 180°", () => {
    [["TW", 121.5, 25], ["FR", 2.35, 48.86], ["RU", 37.6, 55.7], ["RU", -175, 66]].forEach(([id, lng, lat]) => {
      const fit = fitRegions(countryRegions(maps, id), 8.6, 7);
      const back = fit.fromPlan(...fit.toPlan(lng, lat));
      expect(back.lng).toBeCloseTo(lng, 6);
      expect(back.lat).toBeCloseTo(lat, 6);
    });
  });
  it("fills the plan with metropolitan France, not with the gap to French Guiana", () => {
    const [x0] = fitRegions(countryRegions(maps, "FR"), 8.6, 7).toPlan(-4.8, 48.4); // Brest
    const [x1] = fitRegions(countryRegions(maps, "FR"), 8.6, 7).toPlan(7.75, 48.58); // Strasbourg
    expect(x1 - x0).toBeGreaterThan(4);
  });
  it("reads the globe and the flat map back at the marker's position", () => {
    [0, 1].forEach((m) => [[121.5, 25], [-77, 39], [151, -33]].forEach(([lng, lat]) => {
      const { pos, normal } = surfacePoint(lat, lng, m);
      const ray = new Raycaster(pos.clone().addScaledVector(normal, 2), normal.clone().negate()).ray;
      const back = rayToLngLat(ray, m);
      expect(back.lng).toBeCloseTo(lng, 5);
      expect(back.lat).toBeCloseTo(lat, 5);
    }));
    expect(rayToLngLat({ origin: new Vector3(0, 5, 5), direction: new Vector3(0, 0, -1) }, 0)).toBeNull();
  });
  it("suggests a region from each address, with a point inside it", () => {
    const found = UNPLACED_SITES.map((s) => regionsInAddress(maps, s.countryId, s.address));
    expect(found.map((p) => p.map((r) => r.name.zh))).toEqual([["桃園市"], ["巴伐利亞"]]);
    const { lng, lat } = pointInside(found[0][0]);
    expect(placeAt(maps, lng, lat).regions[0].name.zh).toBe("桃園市");
  });
  it("ignores broken or unknown saved placements", () => {
    expect(parsePlacements("{oops", ["A"])).toEqual({});
    expect(parsePlacements("null", ["A"])).toEqual({});
    expect(parsePlacements('{"A":{"lng":1,"lat":2},"B":{"lng":1,"lat":2},"C":{"lng":999,"lat":0}}', ["A", "C"])).toEqual({ A: { lng: 1, lat: 2 } });
  });
});

describe("ring markers", () => {
  const at = (id, countryId, x, y) => ({ site: { id, countryId }, x, y });
  it("merges overlapping rings of one country only, and never the one being placed", () => {
    const points = [at("a", "TW", 0, 0), at("b", "TW", 10, 0), at("c", "JP", 12, 0), at("d", "TW", 200, 0)];
    expect(clusterPoints(points).map((c) => c.key)).toEqual(["a,b", "c", "d"]);
    expect(clusterPoints(points, "b").map((c) => c.key)).toEqual(["a", "b", "c", "d"]);
    expect(clusterPoints(points, "a").map((c) => c.key)).toEqual(["a", "b", "c", "d"]);
  });
  it("moves a label off a neighbour's ring and off the map's edge", () => {
    expect(labelSides([{ x: 200, y: 100, width: 80 }, { x: 260, y: 100, width: 80 }])).toEqual(["left", "right"]);
    expect(labelSides([{ x: 280, y: 100, width: 80 }], 300)).toEqual(["left"]);
  });
  it("adds up rack units across sites, and says so when there are none", () => {
    expect(spaceUsed([{ rooms: [{ racks: [{ uUsed: 21, uTotal: 42 }, { uUsed: 42, uTotal: 42 }] }] }])).toBeCloseTo(0.75);
    expect(spaceUsed(UNPLACED_SITES)).toBeNull();
  });
});

it("counts sites that moved, were added or taken back", () => {
  const a = { A: { lng: 1, lat: 2 }, B: { lng: 3, lat: 4 } };
  expect(countMoved(a, a)).toBe(0);
  expect(countMoved(a, { A: { lng: 1, lat: 2.5 }, C: { lng: 0, lat: 0 } })).toBe(3);
});
