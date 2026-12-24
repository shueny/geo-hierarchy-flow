// Loads the bundled boundary files (public/maps) and shapes them into one form:
//   { id, name: { en, zh }, geometry }
// Same origin only: nothing here talks to a map service, so the map works without internet.
import { feature, neighbors } from "topojson-client";
import { colourIndexes, labelPoint, locate, polygonsOf } from "./regionMath";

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
  shape(tw, tw.objects.counties.geometries, (p) => ({ id: p.COUNTYCODE, name: { en: p.COUNTYENG, zh: p.COUNTYNAME.replace("臺", "台") } }));

// Shapes are asked for on every pointer move while dragging, so each list is built once per map file.
const memo = new WeakMap();
const once = (owner, key, build) => {
  if (!memo.has(owner)) memo.set(owner, new Map());
  const lists = memo.get(owner);
  if (!lists.has(key)) lists.set(key, build());
  return lists.get(key);
};

// Natural Earth writes "-1" for places without an ISO code (Kosovo, Somaliland): use their name as the id
const countryIdOf = (p) => (/^[A-Z]{2}$/.test(p.iso_a2) ? p.iso_a2 : p.country);

const naturalEarth = (p) => ({ id: p.key, name: { en: p.label, zh: p.label_zh || p.label }, countryId: countryIdOf(p) });
const worldStates = (world) =>
  once(world, "*", () => feature(world, statesObject(world)).features.map((f) => ({ ...naturalEarth(f.properties), geometry: f.geometry })));

/** First level of a country. Taiwan uses the Ministry of the Interior's counties, the rest Natural Earth. */
export const countryRegions = ({ world, tw }, countryId) =>
  countryId === "TW"
    ? once(tw, "counties", () => twCounties(tw))
    : once(world, countryId, () => shape(
      world,
      statesObject(world).geometries.filter((g) => countryIdOf(g.properties) === countryId && !OFF_MAP.has(g.properties.label)),
      naturalEarth,
    ));

/** Coordinates → [state or county], or [] outside the country. Taiwan stops at the county too, by design. */
export const regionsAt = (maps, { countryId, lng, lat }) => {
  const found = locate(countryRegions(maps, countryId), lng, lat);
  return found ? [found] : [];
};

/** Any point on earth → { countryId, regions }; countryId is null at sea. */
export const placeAt = (maps, lng, lat) => {
  // Taiwan first: its own file is finer than Natural Earth's coast
  const inTaiwan = regionsAt(maps, { countryId: "TW", lng, lat });
  if (inTaiwan.length) return { countryId: "TW", regions: inTaiwan };
  const state = locate(worldStates(maps.world), lng, lat);
  return state ? { countryId: state.countryId, regions: [state] } : { countryId: null, regions: [] };
};

/** The state or county an address names: "桃園市龜山區…" → [桃園市]. */
export const regionsInAddress = (maps, countryId, address) => {
  const text = address.replaceAll("臺", "台").toLowerCase();
  const found = countryRegions(maps, countryId).find((r) => [r.name.zh, r.name.en].some((n) => n && text.includes(n.toLowerCase())));
  return found ? [found] : [];
};

/** A point well inside a region, for placing a site without dragging. */
export const pointInside = (region) => {
  const [lng, lat] = labelPoint(polygonsOf(region.geometry));
  return { lng, lat };
};

/** Every country id in the boundary file. */
export const allCountries = ({ world }) =>
  once(world, "countries", () => [...new Set(statesObject(world).geometries.map((g) => countryIdOf(g.properties)))]);

const displayNames = {};
/** Country name in the UI language, from the browser's own tables (no request). */
export const countryName = (id, lang) => {
  const locale = lang === "zh" ? "zh-Hant-TW" : "en";
  displayNames[locale] ??= new Intl.DisplayNames([locale], { type: "region" });
  try { return displayNames[locale].of(id); } catch { return id; }
};

export const loadRegionMaps = () =>
  Promise.all([loadMap("world-states"), loadMap("tw-counties")]).then(([world, tw]) => ({ world, tw }));
