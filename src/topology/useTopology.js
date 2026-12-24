// Draft and saved topology, like plan/usePlans.js: nothing is kept until Save.
import { useMemo, useState } from "react";
import { DEVICES } from "./topoData";
import { changesOf, START } from "./topoMath";

const KEY = "geo-hierarchy-flow.topology";
const known = new Set(DEVICES.map((d) => d.id));

const read = () => {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY));
    const t = v?.topo;
    const ok = t && typeof t.at === "object" && Object.keys(t.at).every((id) => known.has(id)) && [t.links, t.accepted, t.blocks].every(Array.isArray);
    return ok ? v : { topo: START, at: null };
  } catch {
    return { topo: START, at: null };
  }
};

export const useTopology = () => {
  const [saved, setSaved] = useState(read);
  const [topo, setTopo] = useState(saved.topo);
  const list = useMemo(() => changesOf(saved.topo, topo), [saved, topo]);
  const save = () => {
    const next = { topo, at: new Date().toISOString() };
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { return false; }
    setSaved(next);
    return true;
  };
  return { topo, setTopo, list, changes: list.length, save, cancel: () => setTopo(saved.topo), savedAt: saved.at };
};
