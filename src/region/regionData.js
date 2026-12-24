// Loads the bundled boundary files (public/maps) and shapes them into one form:
//   { id, name: { en, zh }, geometry }
// Same origin only: nothing here talks to a map service, so the map works without internet.
import { feature, neighbors } from "topojson-client";
import { colourIndexes, locate } from "./regionMath";

export const PALETTE_SIZE = 6;

const cache = new Map();
export const loadMap = (file) => {
  if (!cache.has(file)) {
    const request = fetch(`${import.meta.env.BASE_URL}maps/${file}.json`).then((r) => {
      if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
      return r.json();
    });
    request.catch(() => cache.delete(file)); // let the next visit try again
    cache.set(file, request);
  }
  return cache.get(file);
};

const shape = (topology, geometries, read) => {
  const colours = colourIndexes(neighbors(geometries), PALETTE_SIZE);
  return geometries.map((g, i) => ({ ...read(g.properties), colour: colours[i], geometry: feature(topology, g).geometry }));
};

export const statesObject = (world) => Object.values(world.objects)[0];

// far from the mainland: they would shrink everything else to a corner
const OFF_MAP = new Set(["Alaska", "Hawaii"]);

const twCounties = (tw) =>
  shape(tw, tw.objects.counties.geometries, (p) => ({ id: p.COUNTYCODE, name: { en: p.COUNTYENG, zh: p.COUNTYNAME } }));

export const twTowns = (tw, countyId) =>
  shape(tw, tw.objects.towns.geometries.filter((g) => g.properties.COUNTYCODE === countyId), (p) => ({
    id: p.TOWNCODE, name: { en: p.TOWNENG, zh: p.TOWNNAME },
  }));

/** First level of a country. Taiwan uses the Ministry of the Interior's counties, the rest Natural Earth. */
export const countryRegions = ({ world, tw }, countryId) =>
  countryId === "TW"
    ? twCounties(tw)
    : shape(
      world,
      statesObject(world).geometries.filter((g) => g.properties.iso_a2 === countryId && !OFF_MAP.has(g.properties.label)),
      (p) => ({ id: p.key, name: { en: p.label, zh: p.label_zh || p.label } }),
    );

/** Only Taiwan ships a second level so far. */
export const hasSecondLevel = (countryId) => countryId === "TW";

/** Coordinates → administrative regions, largest first: [台北市, 松山區]. */
export const regionsAt = (maps, { countryId, lng, lat }) => {
  const first = locate(countryRegions(maps, countryId), lng, lat);
  if (!first) return [];
  if (!hasSecondLevel(countryId)) return [first];
  const second = locate(twTowns(maps.tw, first.id), lng, lat);
  return second ? [first, second] : [first];
};

export const loadRegionMaps = () =>
  Promise.all([loadMap("world-states"), loadMap("tw-towns")]).then(([world, tw]) => ({ world, tw }));
