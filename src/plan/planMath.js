// The floor plan as data: no React, no DOM. Lengths are plan units, 40 to the metre.
//
//   plan = {
//     zones: { [areaId]: { x, y, w, h } },   an area without an entry has no range yet
//     racks: { [rackId]: { x, y, rot } },    a rack without an entry is still in the list
//     parts: [{ id, kind, x, y, w, h, rot?, name? }],
//   }
//
// Edits return { plan } or { error: "plan.…" }; the old plan is never touched.
export const M = 40;
/** Metres → whole plan units: 0.6 m steps don't add up exactly in floating point, and touching racks would overlap. */
export const units = (metres) => Math.round(metres * M);
export const SNAP = units(0.3); // walls, columns and rack sides of the base drawing all sit on this grid
export const BUILDING = { x: 0, y: 0, w: units(33.6), h: units(21.6) };

const rect = (x, y, w, h) => ({ x: units(x), y: units(y), w: units(w), h: units(h) });

/** The base drawing (demo): what is built in and can't be moved. */
export const BASE = {
  axesX: [0, 8.4, 16.8, 25.2, 33.6].map(units),
  axesY: [0, 10.8, 21.6].map(units),
  rooms: [
    { id: "power", ...rect(26.4, 0, 7.2, 6) },
    { id: "ups", ...rect(26.4, 6, 7.2, 4.8) },
    { id: "noc", ...rect(26.4, 15.6, 7.2, 6) },
    { id: "gas", ...rect(0, 18, 6, 3.6) },
  ],
  cracs: [rect(0.3, 1.8, 1.2, 2.4), rect(0.3, 5.4, 1.2, 2.4), rect(0.3, 9.3, 1.2, 2.4), rect(0.3, 12.6, 1.2, 2.4), rect(18, 20.1, 2.4, 1.2)],
};
const COLUMN = units(0.6);
export const BASE_COLUMNS = BASE.axesY.flatMap((y) => BASE.axesX
  .filter((x) => !(y !== BASE.axesY[1] && (x === 0 || x === BUILDING.w))) // the outer corners are plain wall
  .map((x) => ({ x: x - COLUMN / 2, y: y - COLUMN / 2, w: COLUMN, h: COLUMN })));

export const PARTS = {
  cold: { w: units(3.6), h: units(1.8) },
  hot: { w: units(3.6), h: units(1.2) },
  block: { w: units(2.4), h: units(1.8) },
  door: { w: units(1.2), h: units(1.2) },
  column: { w: COLUMN, h: COLUMN },
};

export const EMPTY_PLAN = { zones: {}, racks: {}, parts: [] };

export const snap = (v) => Math.round(v / SNAP) * SNAP;
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const contains = (outer, r) =>
  r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h;

/** A rack is 0.6 × 1.2 m. rot counts quarter turns; its front faces down, left, up, right. */
export const rackBox = ({ x, y, rot }) =>
  rot % 2 ? { x, y, w: units(1.2), h: units(0.6) } : { x, y, w: units(0.6), h: units(1.2) };

/** Two corners in any order → a snapped rectangle. */
export const rectFrom = (a, b) => {
  const x = snap(Math.min(a.x, b.x));
  const y = snap(Math.min(a.y, b.y));
  return { x, y, w: snap(Math.max(a.x, b.x)) - x, h: snap(Math.max(a.y, b.y)) - y };
};

const without = (obj, ids) => Object.fromEntries(Object.entries(obj).filter(([id]) => !ids.includes(id)));

export const zoneError = (plan, areaId, r) => {
  if (r.w < units(1.2) || r.h < units(1.2)) return "plan.tooSmall";
  if (!contains(BUILDING, r)) return "plan.outside";
  if (BASE.rooms.some((room) => overlaps(room, r))) return "plan.onRoom";
  if (Object.entries(plan.zones).some(([id, z]) => id !== areaId && overlaps(z, r))) return "plan.onZone";
  return null;
};

/** Sets an area's range. Its racks that no longer fit inside go back to the list ({ returned }). */
export const setZone = (plan, area, r) => {
  const error = zoneError(plan, area.id, r);
  if (error) return { error };
  const out = area.rackIds.filter((id) => plan.racks[id] && !contains(r, rackBox(plan.racks[id])));
  return { plan: { ...plan, zones: { ...plan.zones, [area.id]: r }, racks: without(plan.racks, out) }, returned: out.length };
};

/** What keeps a rack from standing at `at`, or null. */
export const rackError = (plan, area, rackId, at) => {
  const zone = plan.zones[area.id];
  const box = rackBox(at);
  if (!zone) return "plan.noZone";
  if (!contains(zone, box)) return "plan.outOfZone";
  if (Object.entries(plan.racks).some(([id, r]) => id !== rackId && overlaps(rackBox(r), box))) return "plan.onRack";
  if ([...BASE_COLUMNS, ...BASE.cracs, ...plan.parts.filter((p) => p.kind === "column")].some((o) => overlaps(o, box))) return "plan.blocked";
  return null;
};

const checkAll = (plan, areaOf) => {
  for (const [id, r] of Object.entries(plan.racks)) {
    const error = rackError(plan, areaOf(id), id, r);
    if (error) return { error };
  }
  return { plan };
};

export const placeRack = (plan, area, rackId, at) => {
  const spot = { x: snap(at.x), y: snap(at.y), rot: at.rot ?? 0 };
  const error = rackError(plan, area, rackId, spot);
  return error ? { error } : { plan: { ...plan, racks: { ...plan.racks, [rackId]: spot } } };
};

/** First free spot in the area, row by row: placing a rack without dragging. */
export const freeSpot = (plan, area, rackId) => {
  const zone = plan.zones[area.id];
  if (!zone) return null;
  for (const margin of [SNAP * 2, 0]) { // off the edge first: the area's name is written there
    for (let y = zone.y + margin; y < zone.y + zone.h; y += SNAP) {
      for (let x = zone.x + margin; x < zone.x + zone.w; x += SNAP) {
        if (!rackError(plan, area, rackId, { x, y, rot: 0 })) return { x, y, rot: 0 };
      }
    }
  }
  return null;
};

const inside = (p) => ({
  ...p,
  x: Math.min(BUILDING.w - p.w, Math.max(0, snap(p.x))),
  y: Math.min(BUILDING.h - p.h, Math.max(0, snap(p.y))),
});

export const addPart = (plan, id, kind, centre, areaOf) => {
  const size = PARTS[kind];
  const part = inside({ id, kind, ...size, x: centre.x - size.w / 2, y: centre.y - size.h / 2, rot: 0 });
  return checkAll({ ...plan, parts: [...plan.parts, part] }, areaOf);
};

export const updatePart = (plan, id, change, areaOf) =>
  checkAll({ ...plan, parts: plan.parts.map((p) => (p.id === id ? inside({ ...p, ...change }) : p)) }, areaOf);

/** Moves racks and parts together: all of them, or none. moves = { [id]: { x, y } } */
export const moveItems = (plan, moves, areaOf) => {
  const at = (id) => ({ x: snap(moves[id].x), y: snap(moves[id].y) });
  return checkAll({
    ...plan,
    racks: Object.fromEntries(Object.entries(plan.racks).map(([id, r]) => [id, moves[id] ? { ...r, ...at(id) } : r])),
    parts: plan.parts.map((p) => (moves[p.id] ? inside({ ...p, ...at(p.id) }) : p)),
  }, areaOf);
};

/** Puts the selected items on one horizontal line: their tops meet the highest one. */
export const alignRow = (plan, ids, areaOf) => {
  const items = [...Object.entries(plan.racks).map(([id, r]) => ({ id, ...r })), ...plan.parts].filter((i) => ids.includes(i.id));
  const y = Math.min(...items.map((i) => i.y));
  return moveItems(plan, Object.fromEntries(items.map((i) => [i.id, { x: i.x, y }])), areaOf);
};

export const turnRack = (plan, area, id) => {
  const r = plan.racks[id];
  return placeRack(plan, area, id, { ...r, rot: (r.rot + 1) % 4 });
};

/** Racks return to the list, parts are deleted. */
export const removeItems = (plan, ids) =>
  ({ ...plan, racks: without(plan.racks, ids), parts: plan.parts.filter((p) => !ids.includes(p.id)) });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Number of zones, racks and parts that differ. */
export const countChanges = (a, b) => {
  const diff = (p, q) => [...new Set([...Object.keys(p), ...Object.keys(q)])].filter((k) => !same(p[k], q[k])).length;
  const byId = (plan) => Object.fromEntries(plan.parts.map((p) => [p.id, p]));
  return diff(a.zones, b.zones) + diff(a.racks, b.racks) + diff(byId(a), byId(b));
};
