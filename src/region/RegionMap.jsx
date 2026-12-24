// Country → state / county → district, with the sites pinned on their coordinates.
import { useEffect, useMemo, useState } from "react";
import Icon from "../components/Icon";
import { hasWebGL } from "../components/webgl";
import { COUNTRIES, ALL_SITES } from "../data/sites";
import { useLang } from "../i18n";
import RegionScene from "./RegionScene";
import { countryRegions, hasSecondLevel, loadRegionMaps, regionsAt, twTowns } from "./regionData";

const webgl = hasWebGL();

const useRegionMaps = () => {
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

const RegionMap = ({ selectedId, onSelect, onWorld }) => {
  const { t, pick } = useLang();
  const { maps, failed } = useRegionMaps();
  const selected = ALL_SITES.find((s) => s.id === selectedId);
  const [countryId, setCountryId] = useState(selected?.countryId ?? "TW");
  const [regionId, setRegionId] = useState(null);

  const first = useMemo(() => (maps ? countryRegions(maps, countryId) : []), [maps, countryId]);
  const opened = first.find((r) => r.id === regionId);
  const shapes = useMemo(() => (opened ? twTowns(maps.tw, opened.id) : first), [maps, first, opened]);
  const regions = useMemo(() => shapes.map((r) => ({ ...r, text: pick(r.name) })), [shapes, pick]);
  const located = useMemo(
    () => (maps ? ALL_SITES.filter((s) => s.countryId === countryId).map((s) => ({ ...s, path: regionsAt(maps, s) })) : []),
    [maps, countryId],
  );
  const sites = located.filter((s) => !opened || s.path[0]?.id === opened.id).map((s) => ({ ...s, text: pick(s.name) }));
  const here = located.find((s) => s.id === selectedId);

  const go = (id) => { setCountryId(id); setRegionId(null); };
  if (!webgl) return <div className="globe globe--fallback globe--tall">{t("map.noWebgl")}</div>;
  return (
    <div className="region globe globe--tall">
      <div className="region__bar">
        <nav className="crumbs" aria-label="breadcrumb">
          <button type="button" className="link" onClick={onWorld}>{t("crumb.world")}</button>
          <Icon name="chevron" />
          <select aria-label={t("region.country")} value={countryId} onChange={(e) => go(e.target.value)}>
            {COUNTRIES.map((c) => <option key={c.id} value={c.id}>{pick(c.name)}</option>)}
          </select>
          {opened && (
            <>
              <Icon name="chevron" /><span>{pick(opened.name)}</span>
              <button type="button" className="link" onClick={() => setRegionId(null)}>{t("region.up")}</button>
            </>
          )}
        </nav>
        {here && <span className="muted small">{t("region.located")} {[here.countryName, ...here.path.map((r) => r.name)].map(pick).join("・")}</span>}
      </div>
      {failed && <div className="region__note">{t("region.failed")}</div>}
      {!failed && !maps && <div className="region__note">{t("region.loading")}</div>}
      {maps && (
        <RegionScene
          regions={regions} sites={sites} selectedId={selectedId} drillable={hasSecondLevel(countryId) && !opened}
          onOpen={setRegionId} onSelect={onSelect} fallback={<div className="region__note">{t("map.noWebgl")}</div>}
        />
      )}
      <div className="region__credit">{t("region.credit")}</div>
    </div>
  );
};

export default RegionMap;
