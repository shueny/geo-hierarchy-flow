import { useEffect, useState } from "react";
import { loadRegionMaps } from "./regionData";

/** { maps, failed }: maps is null until the boundary files have arrived. */
export const useRegionMaps = () => {
  const [state, setState] = useState({ maps: null, failed: false });
  useEffect(() => {
    let live = true;
    loadRegionMaps().then(
      (maps) => live && setState({ maps, failed: false }),
      (e) => { console.error("[region map]", e); if (live) setState({ maps: null, failed: true }); },
    );
    return () => { live = false; };
  }, []);
  return state;
};
