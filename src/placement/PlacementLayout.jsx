// Settings, first tab: the list of sites beside the map. Drag a site onto any spot of any map to place it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, Legend, ModeToggle } from "../App";
import { ALL_SITES, UNPLACED_SITES } from "../data/sites";
import { useLang } from "../i18n";
import RegionMap from "../region/RegionMap";
import { countryName, hasSecondLevel, placeAt, pointInside, regionsInAddress } from "../region/regionData";
import { useRegionMaps } from "../region/useRegionMaps";
import { readPlacements, savePlacements } from "./placements";
import { useDragToMap } from "./useDragToMap";

// A tilted pushpin; its needle ends at (3, 29) of the 32 × 32 box, which is the spot it marks.
const TIP = { x: 3, y: 29 };
const PushPin = () => (
  <svg className="pushpin" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M3 29 L13 19" stroke="#7d8696" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M8 14 L18 24 L20.5 21.5 L20 17.5 L25 12.5 L27.5 13 L29 11.5 L20.5 3 L19 4.500 L19.500 7 L14.500 12 L10.500 11.500 Z" fill="#c8202f" stroke="#c8202f" strokeWidth="1.500" strokeLinejoin="round" />
    <path d="M15.500 13 L20.500 8" stroke="#ee7a84" strokeWidth="1.800" strokeLinecap="round" />
  </svg>
);

const SITES = [...UNPLACED_SITES, ...ALL_SITES];

const Card = ({ site, title, detail, selected, dragging, badge, onOpen, onGrab, children }) => (
  <li
    className={`place-card${badge ? "" : " is-unplaced"}${selected ? " is-selected" : ""}${dragging ? " is-dragging" : ""}`}
    onPointerDown={(e) => {
      // taken by its pin, the pin's needle is what lands on the map; taken anywhere else, the pointer
      const pin = e.target.closest(".place-card__pin")?.querySelector("svg").getBoundingClientRect();
      onGrab(e.nativeEvent, site.id, pin && { x: pin.left + TIP.x, y: pin.top + TIP.y });
    }}
  >
    <button type="button" className="place-card__main" onClick={onOpen}>
      <span className="place-card__title">{title}{badge && <span className="badge badge--normal">{badge}</span>}</span>
      {detail}
    </button>
    {children}
  </li>
);

const PlacementLayout = () => {
  const { t, pick, lang } = useLang();
  const { maps } = useRegionMaps();
  const [placements, setPlacements] = useState(() => readPlacements(SITES.map((s) => s.id)));
  const [mode, setMode] = useState("2d");
  const [view, setView] = useState({ countryId: "TW", regionId: null });
  const [selectedId, setSelectedId] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const [notice, setNotice] = useState(null); // { text, undo }
  const globePick = useRef(null);
  const regionPick = useRef(null);
  const inRegions = mode === "region";

  useEffect(() => savePlacements(placements), [placements]);

  const sites = useMemo(() => SITES.map((s) => {
    const own = placements[s.id];
    const at = own ?? (Number.isFinite(s.lng) ? s : null);
    if (!at) return s;
    const found = maps ? placeAt(maps, at.lng, at.lat) : { countryId: s.countryId, regions: [] };
    return { ...s, placed: true, lng: at.lng, lat: at.lat, countryId: found.countryId ?? at.countryId, regions: found.regions };
  }), [placements, maps]);
  const placed = useMemo(() => sites.filter((s) => s.placed), [sites]);
  const waiting = sites.filter((s) => !s.placed);

  const nameOf = (countryId, regions) =>
    [countryId && countryName(countryId, lang), ...regions.map((r) => pick(r.name))].filter(Boolean).join("・");
  const spot = (point) => {
    const { countryId, regions } = placeAt(maps, point.lng, point.lat);
    return regions.length ? nameOf(countryId, regions) : t("place.noRegion");
  };
  const levelOf = (countryId, regions) => ({ countryId, regionId: hasSecondLevel(countryId) ? regions[0]?.id ?? null : null });

  const place = (id, point) => {
    const site = sites.find((s) => s.id === id);
    if (!point) { setNotice({ text: t("place.missed", { name: pick(site.name) }) }); return; }
    const found = maps ? placeAt(maps, point.lng, point.lat) : { countryId: null, regions: [] };
    const countryId = found.countryId ?? (inRegions ? view.countryId : null);
    const before = placements;
    setPlacements({ ...placements, [id]: { lng: point.lng, lat: point.lat, countryId } });
    setSelectedId(id);
    // keep the pin in sight when it left the region on screen
    if (inRegions && (countryId !== view.countryId || (view.regionId && found.regions[0]?.id !== view.regionId))) {
      setView(levelOf(countryId, found.regions));
    }
    setNotice({
      text: t("place.done", { name: pick(site.name), where: maps ? spot(point) : `${point.lat.toFixed(3)}, ${point.lng.toFixed(3)}` }),
      undo: () => { setPlacements(before); setNotice(null); },
    });
  };

  const { drag, grab } = useDragToMap({
    pick: (x, y) => (inRegions ? regionPick : globePick).current?.(x, y) ?? null,
    onDrop: place,
  });
  const over = drag?.point && maps ? placeAt(maps, drag.point.lng, drag.point.lat) : null;
  const targetId = over?.regions[view.regionId ? 1 : 0]?.id;
  const dragged = drag && sites.find((s) => s.id === drag.id);

  const open = (site) => {
    setSelectedId(site.id);
    if (!inRegions) setFocusId(site.id);
    else if (site.countryId) setView(levelOf(site.countryId, site.regions ?? []));
  };
  const visit = (countryId, regions) => { setMode("region"); setView(levelOf(countryId, regions)); };

  return (
    <div className="grid-d">
      <section className="card">
        <header className="card__head"><h2>{t("place.title")}</h2></header>
        <div className="place-list">
          <p className="muted small">{t("place.howto")}</p>
          <h3>{t("place.waiting", { n: waiting.length })}</h3>
          {waiting.length === 0 && <p className="muted small">{t("place.allDone")}</p>}
          <ul>
            {waiting.map((s) => {
              const hint = maps ? regionsInAddress(maps, s.countryId, s.address) : [];
              const last = hint.at(-1);
              return (
                <Card
                  key={s.id} site={s} title={pick(s.name)} selected={s.id === selectedId} dragging={drag?.id === s.id}
                  onOpen={() => { setSelectedId(s.id); visit(s.countryId, hint); }} onGrab={grab}
                  detail={<span className="muted small">{s.address}</span>}
                >
                  {/* drag it, or press it to use the place the address names (the way in without a mouse) */}
                  <button
                    type="button" className="place-card__pin" disabled={!maps}
                    title={last ? t("place.pinHint", { where: nameOf(s.countryId, hint) }) : t("place.howto")}
                    aria-label={last ? t("place.putIn", { name: pick(s.name), where: nameOf(s.countryId, hint) }) : t("place.howto")}
                    onClick={() => { if (last) { visit(s.countryId, hint); place(s.id, pointInside(last)); } }}
                  >
                    <PushPin />
                  </button>
                </Card>
              );
            })}
          </ul>
          <h3>{t("place.placed", { n: placed.length })}</h3>
          <ul>
            {placed.map((s) => (
              <Card
                key={s.id} site={s} title={pick(s.name)} badge={t("place.badge")} selected={s.id === selectedId}
                dragging={drag?.id === s.id} onOpen={() => open(s)} onGrab={grab}
                detail={<span className="muted small">{s.regions.length ? nameOf(s.countryId, s.regions) : maps ? t("place.noRegion") : "…"}</span>}
              />
            ))}
          </ul>
        </div>
      </section>
      <section className="card">
        <header className="card__head">
          <h2>{t("map.title")}</h2>
          <span className="muted small">{t("place.mapHint")}</span>
          <span className="spacer" />
          <Legend />
          <ModeToggle mode={mode} setMode={setMode} extra={[{ key: "region", label: t("mode.region") }]} />
        </header>
        <div className={`place-map${drag ? " is-dropping" : ""}`}>
          <Globe
            mode={inRegions ? "2d" : mode} sites={placed} selectedId={selectedId} focusId={focusId} onSelect={setSelectedId}
            soloId={selectedId} onOpenCountry={(countryId) => visit(countryId, [])} pickRef={globePick} onGrab={grab} className={`globe--tall${inRegions ? " is-hidden" : ""}`}
          />
          {inRegions && (
            <RegionMap
              view={view} setView={setView} sites={placed} selectedId={selectedId} targetId={targetId}
              soloId={selectedId} showNames onSelect={setSelectedId} onWorld={() => setMode("2d")} pickRef={regionPick} onGrab={grab}
            />
          )}
          <div className="place-notice" role="status">
            {notice && (
              <span>
                {notice.text}
                {notice.undo && <button type="button" className="link" onClick={notice.undo}>{t("place.undo")}</button>}
              </span>
            )}
          </div>
        </div>
      </section>
      {drag && (
        <div className={`place-ghost${drag.point ? "" : " is-off"}`} style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
          <PushPin />
          <span>
            <b>{pick(dragged.name)}</b>
            {drag.point ? (maps ? spot(drag.point) : "") : t("place.offMap")}
          </span>
        </div>
      )}
    </div>
  );
};

export default PlacementLayout;
