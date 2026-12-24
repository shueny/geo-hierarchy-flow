import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_SITES, COUNTRIES } from "../data/sites";
import { countryRegions, regionsAt, twTowns } from "../region/regionData";
import { fitRegions, inRings, labelPoint } from "../region/regionMath";

const read = (f) => JSON.parse(readFileSync(new URL(`../../public/maps/${f}.json`, import.meta.url)));
const maps = { world: read("world-states"), tw: read("tw-towns") };
const names = (countryId, lng, lat) => regionsAt(maps, { countryId, lng, lat }).map((r) => r.name.zh);

describe("locating coordinates without a network", () => {
  it("finds Taiwan districts", () => {
    expect(names("TW", 121.588, 25.083)).toEqual(["台北市", "內湖區"]);
    expect(names("TW", 121.391, 25.078)).toEqual(["新北市", "林口區"]);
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
  it("lists Taipei's 12 districts", () => {
    const taipei = countryRegions(maps, "TW").find((r) => r.name.zh === "台北市");
    expect(twTowns(maps.tw, taipei.id)).toHaveLength(12);
  });
  it("puts New Taipei's label inside New Taipei, not on Taipei", () => {
    const fit = fitRegions(countryRegions(maps, "TW"), 11, 7);
    const ntpc = fit.regions.find((r) => r.feature.name.zh === "新北市");
    const p = labelPoint(ntpc.polygons);
    expect(ntpc.polygons.some((rings) => inRings(p, rings))).toBe(true);
  });
});
