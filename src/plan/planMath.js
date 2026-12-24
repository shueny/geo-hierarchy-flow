// The floor plan as data: no React, no DOM. Lengths are plan units, 40 to the metre.
//
//   plan = {
//     floor: { w, h, grid, base?, image? },  room size, grid step; base "demo" = the built-in drawing
//     groups: [{ id, areaId, name, x, y, cols, rows }],  named blocks of rack cells: A, B, C
//     zones: { [areaId]: { x, y, w, h } },   an area without an entry has no range yet
//     racks: { [rackId]: { x, y, rot } },    a rack without an entry is still in the list
//     parts: [{ id, kind, x, y, w, h, rot?, name? }],
//   }
//
// A group's cells are numbered 1…N, left to right and then the next row. Numbers belong to the cells
// and are never stored: an empty cell keeps its number, and moving a rack renumbers nothing.
//
// Edits return { plan } or { error: "plan.…" }; the old plan is never touched.
export const M = 40;
/** Metres → whole plan units: 0.6 m steps don't add up exactly in floating point, and touching racks would overlap. */
export const units = (metres) => Math.round(metres * M);
export const CELL = { w: units(0.6), h: units(1.2) }; // one rack
const BUILDING = { x: 0, y: 0, w: units(33.6), h: units(21.6) };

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
export const DEMO_FLOOR = { w: BUILDING.w, h: BUILDING.h, grid: units(0.6), base: "demo" };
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

export const EMPTY_PLAN = { floor: { w: units(6), h: units(6), grid: units(0.6) }, zones: {}, groups: [], racks: {}, parts: [] };

/** Cells = metres ÷ cell size, rounded up: the last cell of a row may be a partial one. */
export const gridCount = ({ w, h, grid }) => ({ cols: Math.ceil(w / grid), rows: Math.ceil(h / grid) });

const snap = (plan, v) => Math.round(v / plan.floor.grid) * plan.floor.grid;
const roomOf = (plan) => ({ x: 0, y: 0, w: plan.floor.w, h: plan.floor.h });
const builtIn = (plan) => (plan.floor.base === "demo" ? { rooms: BASE.rooms, solid: [...BASE_COLUMNS, ...BASE.cracs] } : { rooms: [], solid: [] });
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const contains = (outer, r) =>
  r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h;

/** A rack is 0.6 × 1.2 m. rot counts quarter turns; its front faces down, left, up, right. */
export const rackBox = ({ x, y, rot }) =>
  rot % 2 ? { x, y, w: CELL.h, h: CELL.w } : { x, y, ...CELL };

export const groupBox = (g) => ({ x: g.x, y: g.y, w: g.cols * CELL.w, h: g.rows * CELL.h });
const centre = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const holds = (b, p) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;
const groupAt = (plan, point) => plan.groups.find((g) => holds(groupBox(g), point));
const cellAt = (g, point) => ({ col: Math.floor((point.x - g.x) / CELL.w), row: Math.floor((point.y - g.y) / CELL.h) });

/** The group a rack stands in and its number there: { group, number } or null. */
export const cellOf = (plan, rackId) => {
  const at = plan.racks[rackId];
  const middle = at && centre(rackBox(at));
  const group = at && groupAt(plan, middle);
  if (!group) return null;
  const { col, row } = cellAt(group, middle);
  return { group, number: row * group.cols + col + 1 };
};

/** Two corners in any order → a snapped rectangle. */
export const rectFrom = (plan, a, b) => {
  // the far wall counts as a grid line: with a partial last cell the grid itself stops short of it
  const line = (v, wall) => (Math.abs(v - wall) <= Math.abs(v - snap(plan, v)) ? wall : snap(plan, v));
  const { w, h } = plan.floor;
  const x = line(Math.min(a.x, b.x), w);
  const y = line(Math.min(a.y, b.y), h);
  return { x, y, w: line(Math.max(a.x, b.x), w) - x, h: line(Math.max(a.y, b.y), h) - y };
};

const without = (obj, ids) => Object.fromEntries(Object.entries(obj).filter(([id]) => !ids.includes(id)));

export const zoneError = (plan, areaId, r) => {
  if (r.w < units(1.2) || r.h < units(1.2)) return "plan.tooSmall";
  if (!contains(roomOf(plan), r)) return "plan.outside";
  if (builtIn(plan).rooms.some((room) => overlaps(room, r))) return "plan.onRoom";
  if (Object.entries(plan.zones).some(([id, z]) => id !== areaId && overlaps(z, r))) return "plan.onZone";
  return null;
};

/** Sets an area's range. Racks that no longer fit go back to the list ({ returned }); groups outside are dissolved. */
export const setZone = (plan, area, r) => {
  const error = zoneError(plan, area.id, r);
  if (error) return { error };
  const out = area.rackIds.filter((id) => plan.racks[id] && !contains(r, rackBox(plan.racks[id])));
  return { plan: { ...plan, zones: { ...plan.zones, [area.id]: r }, groups: plan.groups.filter((g) => g.areaId !== area.id || contains(r, groupBox(g))), racks: without(plan.racks, out) }, returned: out.length };
};

/** What keeps a rack from standing at `at`, or null. */
export const rackError = (plan, area, rackId, at) => {
  const zone = plan.zones[area.id];
  const box = rackBox(at);
  if (!zone) return "plan.noZone";
  if (!contains(zone, box)) return "plan.outOfZone";
  if (Object.entries(plan.racks).some(([id, r]) => id !== rackId && overlaps(rackBox(r), box))) return "plan.onRack";
  // inside a group a rack fills exactly one cell; it may not straddle the group's edge either
  const offCell = plan.groups.some((g) => {
    if (!overlaps(groupBox(g), box)) return false;
    return at.rot % 2 || !contains(groupBox(g), box) || (box.x - g.x) % CELL.w !== 0 || (box.y - g.y) % CELL.h !== 0;
  });
  if (offCell) return "plan.offCell";
  if ([...builtIn(plan).solid, ...plan.parts.filter((p) => p.kind === "column")].some((o) => overlaps(o, box))) return "plan.blocked";
  return null;
};

const checkAll = (plan, areaOf) => {
  for (const [id, r] of Object.entries(plan.racks)) {
    const error = rackError(plan, areaOf(id), id, r);
    if (error) return { error };
  }
  return { plan };
};

// Over a group the nearest cell, elsewhere the grid.
const settle = (plan, { x, y, rot = 0 }) => {
  const middle = centre(rackBox({ x, y, rot }));
  const g = groupAt(plan, middle);
  if (!g) return { x: snap(plan, x), y: snap(plan, y), rot };
  const { col, row } = cellAt(g, middle);
  return { x: g.x + col * CELL.w, y: g.y + row * CELL.h, rot: rot % 2 ? 0 : rot };
};

// Racks standing in the way of `id` move right until they touch it, and push on the ones behind them
// up to the first gap. → { racks, pushed: [ids] }
const pushRight = (plan, id) => {
  const racks = { ...plan.racks };
  const pushed = new Set();
  const queue = [id];
  while (queue.length) {
    const by = queue.shift();
    const box = rackBox(racks[by]);
    if (box.x > plan.floor.w) break; // out of the room: the caller refuses it
    Object.keys(racks).forEach((other) => {
      if (other === by || other === id || !overlaps(rackBox(racks[other]), box)) return;
      racks[other] = { ...racks[other], x: box.x + box.w };
      pushed.add(other);
      queue.push(other);
    });
  }
  return { racks, pushed: [...pushed] };
};

/** Stands one rack at a spot. If it is taken, the racks there make room to the right ({ pushed }: how many). */
export const placeRack = (plan, area, rackId, at) => {
  const spot = settle(plan, at);
  const error = rackError({ ...plan, racks: {} }, area, rackId, spot);
  if (error) return { error };
  const { racks, pushed } = pushRight({ ...plan, racks: { ...plan.racks, [rackId]: spot } }, rackId);
  const next = { ...plan, racks };
  const refused = pushed.some((id) => rackError(next, area, id, racks[id]) || cellOf(plan, id)?.group.id !== cellOf(next, id)?.group.id);
  return refused ? { error: "plan.noRoomRight" } : { plan: next, pushed: pushed.length };
};

/** Placing a rack without dragging: the lowest free number in the area's groups, else the first free floor. */
export const freeSpot = (plan, area, rackId) => {
  const zone = plan.zones[area.id];
  if (!zone) return null;
  const free = (x, y) => !rackError(plan, area, rackId, { x, y, rot: 0 });
  for (const g of plan.groups.filter((x) => x.areaId === area.id)) {
    for (let n = 0; n < g.cols * g.rows; n++) {
      const x = g.x + (n % g.cols) * CELL.w;
      const y = g.y + Math.floor(n / g.cols) * CELL.h;
      if (free(x, y)) return { x, y, rot: 0 };
    }
  }
  const { grid } = plan.floor;
  for (const margin of [CELL.w, 0]) { // off the edge first: the area's name is written there
    for (let y = zone.y + margin; y < zone.y + zone.h; y += grid) {
      for (let x = zone.x + margin; x < zone.x + zone.w; x += grid) if (free(x, y)) return { x, y, rot: 0 };
    }
  }
  return null;
};

/* —— groups —— */

const groupError = (plan, g) => {
  const zone = plan.zones[g.areaId];
  const box = groupBox(g);
  if (!zone) return "plan.noZone";
  if (!g.name.trim()) return "plan.noName";
  if (plan.groups.some((o) => o.id !== g.id && o.name === g.name)) return "plan.sameName";
  if (!contains(zone, box)) return "plan.groupOutside";
  if (plan.groups.some((o) => o.id !== g.id && overlaps(groupBox(o), box))) return "plan.onGroup";
  return null;
};

/** A, B, … Z, AA: the first one this floor doesn't use. */
export const nextName = (plan) => {
  const used = new Set(plan.groups.map((g) => g.name));
  const name = (n) => (n < 26 ? "" : name(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
  let n = 0;
  while (used.has(name(n))) n++;
  return name(n);
};

/** A drawn rectangle becomes as many whole cells as fit in it. */
export const groupFrom = (r) => ({ x: r.x, y: r.y, cols: Math.floor(r.w / CELL.w), rows: Math.floor(r.h / CELL.h) });

export const addGroup = (plan, id, area, r, areaOf) => {
  const g = { id, areaId: area.id, name: nextName(plan), ...groupFrom(r) };
  if (!g.cols || !g.rows) return { error: "plan.groupTooSmall" };
  const error = groupError(plan, g);
  return error ? { error } : checkAll({ ...plan, groups: [...plan.groups, g] }, areaOf);
};

/** Name, cols or rows. */
export const updateGroup = (plan, id, change, areaOf) => {
  const g = { ...plan.groups.find((x) => x.id === id), ...change };
  const error = groupError(plan, g);
  return error ? { error } : checkAll({ ...plan, groups: plan.groups.map((x) => (x.id === id ? g : x)) }, areaOf);
};

/* —— floor —— */

/** Room size and grid. Nothing placed may end up outside; a new grid only affects later moves. */
export const setFloor = (plan, change) => {
  const floor = { ...plan.floor, ...change };
  if (!(floor.w >= units(1.2) && floor.h >= units(1.2) && floor.w <= units(200) && floor.h <= units(200))) return { error: "plan.badSize" };
  if (!(floor.grid >= units(0.1) && floor.grid <= units(2))) return { error: "plan.badGrid" };
  const room = { x: 0, y: 0, w: floor.w, h: floor.h };
  if (![...Object.values(plan.zones), ...plan.parts].every((o) => contains(room, o))) return { error: "plan.wontFit" };
  return { plan: { ...plan, floor } };
};

const inside = (plan, p) => ({
  ...p,
  x: Math.min(plan.floor.w - p.w, Math.max(0, snap(plan, p.x))),
  y: Math.min(plan.floor.h - p.h, Math.max(0, snap(plan, p.y))),
});

export const addPart = (plan, id, kind, middle, areaOf) => {
  const size = PARTS[kind];
  const part = inside(plan, { id, kind, ...size, x: middle.x - size.w / 2, y: middle.y - size.h / 2, rot: 0 });
  return checkAll({ ...plan, parts: [...plan.parts, part] }, areaOf);
};

export const updatePart = (plan, id, change, areaOf) =>
  checkAll({ ...plan, parts: plan.parts.map((p) => (p.id === id ? inside(plan, { ...p, ...change }) : p)) }, areaOf);

/** Exact size of a part in plan units, not tied to the grid: columns rarely are. */
export const sizePart = (plan, id, { w, h }, areaOf) => {
  const part = plan.parts.find((p) => p.id === id);
  const size = { w: w ?? part.w, h: h ?? part.h };
  if (![size.w, size.h].every((v) => v >= units(0.1))) return { error: "plan.badPart" };
  if (part.x + size.w > plan.floor.w || part.y + size.h > plan.floor.h) return { error: "plan.partOutside" };
  return checkAll({ ...plan, parts: plan.parts.map((p) => (p.id === id ? { ...p, ...size } : p)) }, areaOf);
};

/** Moves racks, parts and groups together: all of them, or none. A group takes its racks along. moves = { [id]: { x, y } } */
export const moveItems = (plan, moves, areaOf) => {
  const shift = {}; // group id → how far it went
  const groups = plan.groups.map((g) => {
    if (!moves[g.id]) return g;
    const to = { ...g, x: snap(plan, moves[g.id].x), y: snap(plan, moves[g.id].y) };
    shift[g.id] = { x: to.x - g.x, y: to.y - g.y };
    return to;
  });
  const next = { ...plan, groups };
  for (const id of Object.keys(shift)) {
    const error = groupError(next, groups.find((g) => g.id === id));
    if (error) return { error };
  }
  next.racks = Object.fromEntries(Object.entries(plan.racks).map(([id, r]) => {
    const by = shift[cellOf(plan, id)?.group.id];
    if (by) return [id, { ...r, x: r.x + by.x, y: r.y + by.y }];
    return [id, moves[id] ? settle(next, { ...r, ...moves[id] }) : r];
  }));
  next.parts = plan.parts.map((p) => (moves[p.id] ? inside(plan, { ...p, ...moves[p.id] }) : p));
  return checkAll(next, areaOf);
};

/** Puts the selected items on one horizontal line: their tops meet the highest one. */
export const alignRow = (plan, ids, areaOf) => {
  const items = [...Object.entries(plan.racks).map(([id, r]) => ({ id, ...r })), ...plan.parts].filter((i) => ids.includes(i.id));
  const y = Math.min(...items.map((i) => i.y));
  return moveItems(plan, Object.fromEntries(items.map((i) => [i.id, { x: i.x, y }])), areaOf);
};

/** A quarter turn, or half a turn inside a group, whose cells only run one way. */
export const turnRack = (plan, area, id) => {
  const at = { ...plan.racks[id], rot: (plan.racks[id].rot + (cellOf(plan, id) ? 2 : 1)) % 4 };
  const error = rackError(plan, area, id, at);
  return error ? { error } : { plan: { ...plan, racks: { ...plan.racks, [id]: at } } };
};

/** Racks return to the list, parts are deleted, groups dissolve (their racks stay where they are). */
export const removeItems = (plan, ids) =>
  ({ ...plan, groups: plan.groups.filter((g) => !ids.includes(g.id)), racks: without(plan.racks, ids), parts: plan.parts.filter((p) => !ids.includes(p.id)) });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Number of zones, groups, racks, parts and floor settings that differ. */
export const countChanges = (a, b) => {
  const diff = (p, q) => [...new Set([...Object.keys(p), ...Object.keys(q)])].filter((k) => !same(p[k], q[k])).length;
  const byId = (list) => Object.fromEntries(list.map((p) => [p.id, p]));
  return diff(a.zones, b.zones) + diff(a.racks, b.racks) + diff(byId(a.parts), byId(b.parts)) + diff(byId(a.groups), byId(b.groups)) + diff(a.floor, b.floor);
};
