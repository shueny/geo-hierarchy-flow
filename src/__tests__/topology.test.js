import { describe, expect, it } from "vitest";
import {
  acceptPorts, addBlock, arrange, blockOf, changesOf, connect, linksOf, moveItems, NODE, placeDevice, removeDevice, START, todoOf, updateLink,
} from "../topology/topoMath";

const ids = (topo) => todoOf(topo).map((i) => i.id);
const line = (topo, id) => linksOf(topo).find((l) => l.id === id);

describe("to-do list", () => {
  it("lists unseen devices, then ones the probe saw, then changed ports", () => {
    expect(ids(START)).toEqual(["KVM-01", "PDU-01", "BACKUP-01", "l10"]);
    expect(todoOf(START)[2].near).toBe("SW-ACC-1");
  });
  it("adding a device brings its probed line and clears the entry", () => {
    const next = placeDevice(START, "BACKUP-01");
    expect(line(START, "l11")).toBeUndefined();
    expect(line(next, "l11").state).toBe("auto");
    expect(ids(next)).not.toContain("BACKUP-01");
    expect(next.at["BACKUP-01"].y).toBeGreaterThan(next.at["SW-ACC-1"].y);
  });
  it("accepting found ports replaces the ones on record", () => {
    expect(line(START, "l10")).toMatchObject({ state: "mismatch", portA: "Gi0/8" });
    expect(line(acceptPorts(START, "l10"), "l10")).toMatchObject({ state: "auto", portA: "Gi0/20" });
  });
});

describe("lines", () => {
  it("are down when either end is", () => expect([line(START, "l6").state, line(START, "l9").state]).toEqual(["down", "down"]));
  it("can be drawn once between two devices", () => {
    const { topo } = connect(START, "m1", "VM-HOST-1", "SW-CORE-2");
    expect(line(topo, "m1").state).toBe("manual");
    expect(connect(topo, "m2", "SW-CORE-2", "VM-HOST-1").error).toBe("topo.sameLink");
    expect(connect(topo, "m2", "RT-01", "RT-01").error).toBe("topo.badLink");
    expect(removeDevice(topo, "VM-HOST-1").links).toEqual([]);
  });
});

describe("arranging", () => {
  const overlap = (at) => Object.values(at).some((a, i, all) => all.slice(i + 1).some((b) => Math.abs(a.x - b.x) < NODE.w && Math.abs(a.y - b.y) < NODE.h));
  it("puts parents above their children, with nothing on top of anything", () => {
    const all = ["KVM-01", "PDU-01", "BACKUP-01"].reduce((t, id) => placeDevice(t, id), START);
    expect(overlap(all.at)).toBe(false);
    const { at } = arrange(all);
    expect(overlap(at)).toBe(false);
    expect(at["FW-01"].y).toBeLessThan(at["RT-01"].y);
    expect(at["SW-CORE-1"].y).toBe(at["SW-CORE-2"].y);
    expect(at["DB-01"].y).toBeGreaterThan(at["SW-ACC-1"].y);
  });
  it("keeps devices in the frame they were in", () => {
    const p = START.at["WEB-02"];
    const framed = addBlock(START, "b1", "DMZ", { x: p.x + NODE.w / 2, y: p.y + NODE.h / 2 });
    expect(blockOf(framed, "WEB-02").id).toBe("b1");
    expect(blockOf(arrange(framed), "WEB-02").id).toBe("b1");
  });
});

it("a moved frame takes its devices along, and only those", () => {
  const p = START.at["WEB-02"];
  const framed = addBlock(START, "b1", "DMZ", { x: p.x + NODE.w / 2, y: p.y + NODE.h / 2 });
  const b = framed.blocks[0];
  const next = moveItems(framed, { b1: { x: b.x + 50, y: b.y + 20 } });
  expect(next.at["WEB-02"]).toEqual({ x: p.x + 50, y: p.y + 20 });
  expect(next.at["FW-01"]).toEqual(START.at["FW-01"]);
});

it("the change list says what differs, and is empty again when undone", () => {
  let next = connect(placeDevice(START, "KVM-01"), "m1", "KVM-01", "SW-ACC-1").topo;
  next = acceptPorts(moveItems(next, { "FW-01": { x: 0, y: -90 } }), "l10");
  expect(changesOf(START, next).map((c) => c.key)).toEqual(["placed", "accepted", "linkAdded", "moved"]);
  expect(changesOf(next, updateLink(next, "m1", { portA: "eth0" })).map((c) => c.key)).toEqual(["linkChanged"]);
  expect(changesOf(START, START)).toEqual([]);
});
