// "World › country" in the top left of every map: names where you are and jumps to any country.
import { useMemo } from "react";
import Icon from "../components/Icon";
import { useLang } from "../i18n";
import { allCountries, countryName } from "./regionData";
import { useRegionMaps } from "./useRegionMaps";

/** @param countryId null on the world map; the menu then asks for a country */
const CountryNav = ({ countryId = null, sites, onWorld, onCountry, children }) => {
  const { t, lang } = useLang();
  const { maps } = useRegionMaps();
  const { used, rest } = useMemo(() => {
    if (!maps) return { used: [], rest: [] };
    const ids = new Set(sites.map((s) => s.countryId));
    const all = allCountries(maps)
      .map((id) => ({ id, name: countryName(id, lang) }))
      .sort((a, b) => a.name.localeCompare(b.name, lang === "zh" ? "zh-Hant" : "en"));
    return { used: all.filter((c) => ids.has(c.id)), rest: all.filter((c) => !ids.has(c.id)) };
  }, [maps, sites, lang]);
  const option = (c) => <option key={c.id} value={c.id}>{c.name}</option>;
  return (
    <div className="region__bar">
      <nav className="crumbs" aria-label="breadcrumb">
        {countryId ? <button type="button" className="link" onClick={onWorld}>{t("crumb.world")}</button> : <span>{t("crumb.world")}</span>}
        <Icon name="chevron" />
        <select aria-label={t("region.country")} value={countryId ?? ""} onChange={(e) => onCountry(e.target.value)}>
          {!countryId && <option value="" disabled>{t("region.choose")}</option>}
          {countryId && !maps && <option value={countryId}>{countryName(countryId, lang)}</option>}
          <optgroup label={t("region.used")}>{used.map(option)}</optgroup>
          <optgroup label={t("region.rest")}>{rest.map(option)}</optgroup>
        </select>
      </nav>
      {children}
    </div>
  );
};

export default CountryNav;
