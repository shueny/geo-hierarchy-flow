// The topology as data. No React, no DOM.
//
//   topo = {
//     at: { [deviceId]: { x, y } },          a device without a position is still in the to-do list
//     links: [{ id, a, portA, b, portB }],   drawn by hand; probed links are not stored here
//     accepted: [linkId],                    probed links whose newly found ports were accepted
//     blocks: [{ id, name, x, y, w, h }],    named frames
//     source: "whatsup" | "snmp", period: "daily" | "hourly" | "weekly",
//   }
//
// Devices, their status and the probed links stay with the backend.
import { DEVICES, PROBED_LINKS, START_ON_MAP, TYPE_ORDER } from "./topoData";

export const NODE = { w: 156, h: 54 };
export const GRID = 10;
const GAP = { x: 44, y: 76 };
const BLOCK = { w: 360, h: 140 };
const snap = (v) => Math.round(v / GRID) * GRID;
const byId = new Map(DEVICES.map((d) => [d.id, d]));
export const deviceOf = (id) => byId.get(id);

const middle = (at) => ({ x: at.x + NODE.w / 2, y: at.y + NODE.h / 2 });
const holds = (b, p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
/** The frame a device stands in, by its middle. */
export const blockOf = (topo, id) => topo.blocks.find((b) => holds(b, middle(topo.at[id])));

/** Every line on the map, probed and drawn: [{ id, a, portA, b, portB, state: "auto" | "manual" | "mismatch" | "down" }] */
export const linksOf = (topo) => {
  const shown = (l) => topo.at[l.a] && topo.at[l.b];
  const down = (l) => [l.a, l.b].some((id) => deviceOf(id).status === "down");
  const probed = PROBED_LINKS.filter(shown).map(({ found, ...l }) => {
    const accepted = topo.accepted.includes(l.id);
    return { ...l, ...(accepted ? found : null), manual: false, state: down(l) ? "down" : found && !accepted ? "mismatch" : "auto" };
  });
  return [...probed, ...topo.links.filter(shown).map((l) => ({ ...l, manual: true, state: down(l) ? "down" : "manual" }))];
};

/** What waits for the user: devices off the map (with the switch they were seen on, if any), then changed ports. */
export const todoOf = (topo) => [
  ...DEVICES.filter((d) => !topo.at[d.id]).map((d) => {
    const seen = PROBED_LINKS.find((l) => (l.a === d.id && topo.at[l.b]) || (l.b === d.id && topo.at[l.a]));
    return { kind: "device", id: d.id, device: d, near: seen ? (seen.a === d.id ? seen.b : seen.a) : null };
  }).sort((a, b) => !!a.near - !!b.near),
  ...PROBED_LINKS.filter((l) => l.found && !topo.accepted.includes(l.id) && topo.at[l.a] && topo.at[l.b]).map((l) => ({ kind: "ports", id: l.id, link: l })),
];

const clash = (at, x, y) => Object.values(at).some((o) => Math.abs(o.x - x) < NODE.w + 20 && Math.abs(o.y - y) < NODE.h + 20);

/** Puts a device on the map: at a point, else below the device it was seen on, else under everything. */
export const placeDevice = (topo, id, point) => {
  let x;
  let y;
  if (point) { x = snap(point.x - NODE.w / 2); y = snap(point.y - NODE.h / 2); } else {
    const near = todoOf(topo).find((i) => i.id === id)?.near;
    const spots = Object.values(topo.at);
    x = near ? topo.at[near].x : Math.min(0, ...spots.map((p) => p.x));
    y = near ? topo.at[near].y + NODE.h + GAP.y : Math.max(0, ...spots.map((p) => p.y + NODE.h + GAP.y));
    while (clash(topo.at, x, y)) x += NODE.w + GAP.x;
  }
  return { ...topo, at: { ...topo.at, [id]: { x, y } } };
};

/** Takes a device off the map, with the lines drawn to it. */
export const removeDevice = (topo, id) => {
  const { [id]: _, ...at } = topo.at;
  return { ...topo, at, links: topo.links.filter((l) => l.a !== id && l.b !== id) };
};

export const acceptPorts = (topo, linkId) => ({ ...topo, accepted: [...topo.accepted, linkId] });

export const connect = (topo, id, a, b) => {
  if (!topo.at[a] || !topo.at[b] || a === b) return { error: "topo.badLink" };
  if (linksOf(topo).some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return { error: "topo.sameLink" };
  return { topo: { ...topo, links: [...topo.links, { id, a, portA: "", b, portB: "" }] } };
};
export const updateLink = (topo, id, change) => ({ ...topo, links: topo.links.map((l) => (l.id === id ? { ...l, ...change } : l)) });
export const removeLink = (topo, id) => ({ ...topo, links: topo.links.filter((l) => l.id !== id) });

export const addBlock = (topo, id, name, point) =>
  ({ ...topo, blocks: [...topo.blocks, { id, name, x: snap(point.x - BLOCK.w / 2), y: snap(point.y - BLOCK.h / 2), ...BLOCK }] });
export const updateBlock = (topo, id, change) => ({ ...topo, blocks: topo.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)) });
export const removeBlock = (topo, id) => ({ ...topo, blocks: topo.blocks.filter((b) => b.id !== id) });

/** moves = { [deviceId | blockId]: { x, y } }. A frame takes the devices inside it along. */
export const moveItems = (topo, moves) => {
  const at = Object.fromEntries(Object.entries(topo.at).map(([id, p]) => {
    if (moves[id]) return [id, { x: snap(moves[id].x), y: snap(moves[id].y) }];
    const b = blockOf(topo, id);
    const to = b && moves[b.id];
    return [id, to ? { x: p.x + snap(to.x) - b.x, y: p.y + snap(to.y) - b.y } : p];
  }));
  return { ...topo, at, blocks: topo.blocks.map((b) => (moves[b.id] ? { ...b, x: snap(moves[b.id].x), y: snap(moves[b.id].y) } : b)) };
};

/**
 * Tidy tree from the firewall down: each device sits under the one it was reached through, parents
 * centred over their children, unconnected devices in a last row. Frames are fitted around the
 * devices they held.
 */
export const arrange = (topo) => {
  const rank = (id) => TYPE_ORDER.indexOf(deviceOf(id).type);
  const ids = Object.keys(topo.at).sort((a, b) => rank(a) - rank(b));
  const links = linksOf(topo);
  const next = (id) => links.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []));
  const seen = new Set();
  const at = {};
  let column = 0;
  let deepest = 0;
  const loose = ids.filter((id) => !next(id).length);
  ids.filter((id) => next(id).length).forEach((root) => {
    if (seen.has(root)) return;
    const children = new Map();
    const queue = [root];
    seen.add(root);
    while (queue.length) { // breadth first: everyone hangs from the shortest way to the root
      const id = queue.shift();
      const kids = next(id).filter((k) => !seen.has(k));
      kids.forEach((k) => seen.add(k));
      children.set(id, kids);
      queue.push(...kids);
    }
    const place = (id, depth) => {
      deepest = Math.max(deepest, depth);
      const xs = children.get(id).map((k) => place(k, depth + 1));
      const x = xs.length ? (xs[0] + xs.at(-1)) / 2 : column++;
      at[id] = { x: snap(x * (NODE.w + GAP.x)), y: snap(depth * (NODE.h + GAP.y)) };
      return x;
    };
    place(root, 0);
  });
  loose.forEach((id, i) => { at[id] = { x: snap(i * (NODE.w + GAP.x)), y: snap((deepest + 1) * (NODE.h + GAP.y)) }; });
  const blocks = topo.blocks.map((b) => {
    const inside = Object.keys(topo.at).filter((id) => blockOf(topo, id)?.id === b.id).map((id) => at[id]);
    if (!inside.length) return b;
    const x = Math.min(...inside.map((p) => p.x)) - 20;
    const y = Math.min(...inside.map((p) => p.y)) - 40;
    return { ...b, x, y, w: Math.max(...inside.map((p) => p.x)) + NODE.w + 20 - x, h: Math.max(...inside.map((p) => p.y)) + NODE.h + 20 - y };
  });
  return { ...topo, at, blocks };
};

export const START = arrange({
  at: Object.fromEntries(START_ON_MAP.map((id) => [id, { x: 0, y: 0 }])), links: [], accepted: [], blocks: [], source: "whatsup", period: "daily",
});

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** What differs, for the change list: [{ key, vars }], keys under "topo.change.". Moves count as one entry. */
export const changesOf = (before, after) => {
  const out = [];
  const add = (key, vars) => out.push({ key, vars });
  const lineOf = (l) => ({ a: l.a, b: l.b });
  Object.keys(after.at).filter((id) => !before.at[id]).forEach((id) => add("placed", { name: id }));
  Object.keys(before.at).filter((id) => !after.at[id]).forEach((id) => add("removed", { name: id }));
  after.accepted.filter((id) => !before.accepted.includes(id)).forEach((id) => add("accepted", lineOf(PROBED_LINKS.find((l) => l.id === id))));
  [["links", "link", lineOf], ["blocks", "block", (b) => ({ name: b.name })]].forEach(([list, key, vars]) => {
    const old = new Map(before[list].map((i) => [i.id, i]));
    const now = new Map(after[list].map((i) => [i.id, i]));
    after[list].forEach((i) => { if (!old.has(i.id)) add(`${key}Added`, vars(i)); else if (!same(old.get(i.id), i)) add(`${key}Changed`, vars(i)); });
    before[list].forEach((i) => { if (!now.has(i.id)) add(`${key}Removed`, vars(i)); });
  });
  const moved = Object.keys(after.at).filter((id) => before.at[id] && !same(before.at[id], after.at[id])).length;
  if (moved) add("moved", { n: moved });
  if (before.source !== after.source) add("source");
  if (before.period !== after.period) add("period");
  return out;
};
