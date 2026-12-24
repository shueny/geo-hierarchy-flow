// Which areas a floor has (from the demo sites) and the plan each floor starts with.
import { ALL_SITES } from "../data/sites";
import { EMPTY_PLAN, units } from "./planMath";

// An area that is still waiting for its range, so the drawing step has something to do.
const EXTRA = {
  "TPE1/1F": [{ id: "TPE1-N", name: { en: "Network area", zh: "網通區" }, racks: ["N1", "N2", "N3"].map((name) => ({ id: `TPE1-N-${name}`, name })) }],
};

export const floorKey = (siteId, floor) => `${siteId}/${floor}`;
export const floorsOf = (site) => [...new Set(site.rooms.map((r) => r.floor))];

const area = ({ id, name, racks }) => ({ id, name, racks: racks.map((r) => ({ id: r.id, name: r.name })), rackIds: racks.map((r) => r.id) });
export const areasOf = (site, floor) =>
  [...site.rooms.filter((r) => r.floor === floor), ...(EXTRA[floorKey(site.id, floor)] ?? [])].map(area);

const row = (ids, x, y, rot) => Object.fromEntries(ids.map((id, i) => [id, { x: units(x + i * 0.6), y: units(y), rot }]));
const rackIds = (hall, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${hall}-R${String(from + i).padStart(2, "0")}`);
const part = (id, kind, x, y, w, h) => ({ id, kind, x: units(x), y: units(y), w: units(w), h: units(h), rot: 0 });

const SEED = {
  "TPE1/1F": {
    zones: {
      "TPE1-A": { x: units(2.4), y: units(1.2), w: units(14.4), h: units(9) },
      "TPE1-B": { x: units(2.4), y: units(11.4), w: units(14.4), h: units(6) },
    },
    racks: { ...row(rackIds("TPE1-A", 1, 6), 4.8, 2.4, 0), ...row(rackIds("TPE1-A", 7, 12), 4.8, 5.4, 2), ...row(rackIds("TPE1-B", 1, 4), 4.8, 13.2, 0) },
    parts: [part("p1", "cold", 4.8, 3.6, 3.6, 1.8), part("p2", "hot", 4.8, 6.6, 3.6, 1.2), part("p3", "cold", 4.8, 14.4, 4.8, 1.8)],
  },
};
export const seedPlan = (key) => SEED[key] ?? EMPTY_PLAN;

export const PLAN_SITES = ALL_SITES;
