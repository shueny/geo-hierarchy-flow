// Where the user put each site: { [siteId]: { lng, lat, countryId } }. Coordinates, never screen
// pixels, so a pin stays put when the map is resized, rotated or swapped for another one.
// countryId is the map's country when the point is at sea and belongs to none.
const KEY = "geo-hierarchy-flow.placements";

const valid = (p) =>
  p && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180 && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90;

export const parsePlacements = (text, knownIds) => {
  try {
    const known = new Set(knownIds);
    return Object.fromEntries(Object.entries(JSON.parse(text) ?? {}).filter(([id, p]) => known.has(id) && valid(p)));
  } catch {
    return {};
  }
};

export const readPlacements = (knownIds) => {
  try { return parsePlacements(window.localStorage.getItem(KEY), knownIds); } catch { return {}; }
};

export const savePlacements = (placements) => {
  try { window.localStorage.setItem(KEY, JSON.stringify(placements)); } catch { /* private mode: kept for this visit */ }
};
