// Draft and saved placements, like the other settings tabs: nothing is kept until Save.
import { useMemo, useState } from "react";
import { ALL_SITES, UNPLACED_SITES } from "../data/sites";
import { countMoved, readPlacements, readSavedAt, savePlacements } from "./placements";

export const SITES = [...UNPLACED_SITES, ...ALL_SITES];

export const usePlacements = () => {
  const [saved, setSaved] = useState(() => ({ placements: readPlacements(SITES.map((s) => s.id)), at: readSavedAt() }));
  const [placements, setPlacements] = useState(saved.placements);
  const changes = useMemo(() => countMoved(saved.placements, placements), [saved, placements]);
  const save = () => {
    const at = new Date().toISOString();
    if (!savePlacements(placements, at)) return false;
    setSaved({ placements, at });
    return true;
  };
  return { placements, setPlacements, changes, save, cancel: () => setPlacements(saved.placements), savedAt: saved.at };
};
