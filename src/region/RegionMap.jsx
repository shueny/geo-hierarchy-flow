// Country → state / county → district, with the sites pinned on their coordinates.
// Controlled: the parent owns `view` ({ countryId, regionId }), so lists beside the map can steer it.
import { useCallback, useMemo, useRef } from "react";
import Icon from "../components/Icon";
import { hasWebGL } from "../components/webgl";
import { useLang } from "../i18n";
import MarkerLayer from "../markers/MarkerLayer";
import RegionScene from "./RegionScene";
import { allCountries, countryName, countryRegions, hasSecondLevel, regionsAt, townsOf } from "./regionData";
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
const RegionMap = ({ view, setView, sites, selectedId, targetId, onSelect, onWorld, pickRef, onGrab, soloId, inset = 0, showNames = false, className = "globe--tall" }) => {
  const { t, pick, lang } = useLang();
  const { maps, failed } = useRegionMaps();
  const { countryId, regionId } = view;
  const markersRef = useRef(null);

  const first = useMemo(() => (maps ? countryRegions(maps, countryId) : []), [maps, countryId]);
  const opened = first.find((r) => r.id === regionId);
  const shapes = useMemo(() => (opened ? townsOf(maps, opened.id) : first), [maps, first, opened]);
  const regions = useMemo(() => shapes.map((r) => ({ ...r, text: pick(r.name) })), [shapes, pick]);
  const located = useMemo(
    () => (maps ? sites.filter((s) => s.countryId === countryId).map((s) => ({ ...s, path: regionsAt(maps, s) })) : []),
    [maps, sites, countryId],
  );
  const shown = useMemo(() => located.filter((s) => !opened || s.path[0]?.id === opened.id), [located, opened]);
  const groupName = useCallback((list) => [...new Set(list.map((s) => pick((s.path[opened ? 1 : 0] ?? s.path[0])?.name)))].filter(Boolean).join("・") || null, [pick, opened]);
  const here = located.find((s) => s.id === selectedId);

  const countries = useMemo(() => {
    if (!maps) return { used: [], rest: [] };
    const ids = new Set(sites.map((s) => s.countryId));
    const all = allCountries(maps)
      .map((id) => ({ id, name: countryName(id, lang) }))
      .sort((a, b) => a.name.localeCompare(b.name, lang === "zh" ? "zh-Hant" : "en"));
    return { used: all.filter((c) => ids.has(c.id)), rest: all.filter((c) => !ids.has(c.id)) };
  }, [maps, sites, lang]);
  const option = (c) => <option key={c.id} value={c.id}>{c.name}</option>;

  if (!webgl) return <div className="globe globe--fallback">{t("map.noWebgl")}</div>;
  return (
    <div className={`region globe ${className}`} style={{ "--inset": `${inset}px` }}>
      <div className="region__bar">
        <nav className="crumbs" aria-label="breadcrumb">
          <button type="button" className="link" onClick={onWorld}>{t("crumb.world")}</button>
          <Icon name="chevron" />
          <select aria-label={t("region.country")} value={countryId} onChange={(e) => setView({ countryId: e.target.value, regionId: null })}>
            {!maps && <option value={countryId}>{countryName(countryId, lang)}</option>}
            <optgroup label={t("region.used")}>{countries.used.map(option)}</optgroup>
            <optgroup label={t("region.rest")}>{countries.rest.map(option)}</optgroup>
          </select>
          {opened && (
            <>
              <Icon name="chevron" /><span>{pick(opened.name)}</span>
              <button type="button" className="link" onClick={() => setView({ countryId, regionId: null })}>{t("region.up")}</button>
            </>
          )}
        </nav>
        {here && <span className="muted small">{t("region.located")} {[countryName(countryId, lang), ...here.path.map((r) => pick(r.name))].join("・")}</span>}
      </div>
      {failed && <div className="region__note">{t("region.failed")}</div>}
      {!failed && !maps && <div className="region__note">{t("region.loading")}</div>}
      {maps && regions.length > 0 && (
        <RegionScene
          regions={regions} targetId={targetId} drillable={hasSecondLevel(countryId) && !opened} showNames={showNames}
          inset={inset} pickRef={pickRef} markersRef={markersRef} onOpen={(id) => setView({ countryId, regionId: id })}
          fallback={<div className="region__note">{t("map.noWebgl")}</div>}
        />
      )}
      {maps && regions.length > 0 && (
        <MarkerLayer ref={markersRef} sites={shown} selectedId={selectedId} soloId={soloId} groupName={groupName} onSelect={onSelect} onGrab={onGrab} />
      )}
      <div className="region__credit">{t("region.credit")}</div>
    </div>
  );
};

export default RegionMap;
