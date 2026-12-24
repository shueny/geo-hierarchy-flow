// One country with its states or counties, and the sites on their coordinates.
// Controlled: the parent owns countryId, so lists beside the map can steer it.
import { useCallback, useMemo, useRef } from "react";
import { hasWebGL } from "../components/webgl";
import { useLang } from "../i18n";
import MarkerLayer from "../markers/MarkerLayer";
import CountryNav from "./CountryNav";
import RegionScene from "./RegionScene";
import { countryName, countryRegions, regionsAt } from "./regionData";
import { useRegionMaps } from "./useRegionMaps";

const webgl = hasWebGL();

/**
 * @param sites    [{ id, name, status, countryId, lng, lat, rooms }]
 * @param targetId region under something being dragged (tinted like a hovered one)
 * @param pickRef  receives (clientX, clientY) => { lng, lat } | null
 * @param onGrab   (pointerEvent, siteId, centre) => void — makes markers movable
 * @param inset    pixels covered by a panel on the right
 * @param showNames write region names on the map, not only on hover
 */
const RegionMap = ({ countryId, onCountry, sites, selectedId, targetId, onSelect, onWorld, pickRef, onGrab, soloId, inset = 0, showNames = false, className = "globe--tall" }) => {
  const { t, pick, lang } = useLang();
  const { maps, failed } = useRegionMaps();
  const markersRef = useRef(null);

  const regions = useMemo(() => (maps ? countryRegions(maps, countryId).map((r) => ({ ...r, text: pick(r.name) })) : []), [maps, countryId, pick]);
  const located = useMemo(
    () => (maps ? sites.filter((s) => s.countryId === countryId).map((s) => ({ ...s, path: regionsAt(maps, s) })) : []),
    [maps, sites, countryId],
  );
  const groupName = useCallback((list) => [...new Set(list.map((s) => pick(s.path[0]?.name)))].filter(Boolean).join("・") || null, [pick]);
  const here = located.find((s) => s.id === selectedId);

  if (!webgl) return <div className="globe globe--fallback">{t("map.noWebgl")}</div>;
  return (
    <div className={`region globe ${className}`} style={{ "--inset": `${inset}px` }}>
      <CountryNav countryId={countryId} sites={sites} onWorld={onWorld} onCountry={onCountry}>
        {here && <span className="muted small">{t("region.located")} {[countryName(countryId, lang), ...here.path.map((r) => pick(r.name))].join("・")}</span>}
      </CountryNav>
      {failed && <div className="region__note">{t("region.failed")}</div>}
      {!failed && !maps && <div className="region__note">{t("region.loading")}</div>}
      {maps && regions.length > 0 && (
        <RegionScene
          regions={regions} targetId={targetId} showNames={showNames}
          inset={inset} pickRef={pickRef} markersRef={markersRef}
          fallback={<div className="region__note">{t("map.noWebgl")}</div>}
        />
      )}
      {maps && regions.length > 0 && (
        <MarkerLayer ref={markersRef} sites={located} selectedId={selectedId} soloId={soloId} groupName={groupName} onSelect={onSelect} onGrab={onGrab} />
      )}
      <div className="region__credit">{t("region.credit")}</div>
    </div>
  );
};

export default RegionMap;
