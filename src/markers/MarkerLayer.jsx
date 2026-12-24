// Ring markers over any map: the dot is the status, the arc is the space (U) in use.
//
// The map calls update(project) on every frame it draws; positions go straight to the DOM, and
// React only re-renders when the grouping or a label side changes.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { spaceUsed, worstStatus } from "../data/sites";
import { useLang } from "../i18n";
import { countryName } from "../region/regionData";
import { clusterPoints, labelSides } from "./markerLayout";

const ARC = 2 * Math.PI * 21;

const Ring = ({ status, used }) => (
  <svg className="ring" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
    <circle className="ring__track" cx="24" cy="24" r="21" />
    {used !== null && (
      <circle className="ring__arc" cx="24" cy="24" r="21" strokeDasharray={`${ARC * used} ${ARC}`} transform="rotate(-90 24 24)" />
    )}
    <circle className={`ring__dot ring__dot--${used === null ? "none" : status}`} cx="24" cy="24" r="15" />
  </svg>
);

/**
 * @param sites         [{ id, name, countryId, status, rooms }]
 * @param soloId        keep this site out of any group
 * @param groupName     (sites) => string — a group's place name; the country by default
 * @param onSelect      (siteId) => void
 * @param onOpenCountry (countryId) => void — clicking a group; without it a group opens a list of its sites
 * @param onGrab        (pointerEvent, siteId, centre) => void — makes single markers movable
 * @param compact       hide labels until hovered or selected
 */
const MarkerLayer = forwardRef(({ sites, selectedId, soloId, groupName, onSelect, onOpenCountry, onGrab, compact }, ref) => {
  const { t, pick, lang } = useLang();
  const hostRef = useRef(null);
  const projectRef = useRef(null);
  const nodes = useRef(new Map());
  const signature = useRef("");
  const [groups, setGroups] = useState([]);
  const [openKey, setOpenKey] = useState(null);

  const textOf = useCallback((list) => {
    const used = spaceUsed(list);
    return {
      used,
      title: list.length > 1 ? t("marker.group", { place: groupName?.(list) ?? countryName(list[0].countryId, lang), n: list.length }) : pick(list[0].name),
      sub: used === null ? t("marker.noData") : t("marker.space", { pct: Math.round(used * 100) }),
    };
  }, [t, pick, lang, groupName]);

  const layout = useCallback(() => {
    if (!projectRef.current) return;
    const points = sites.map((site) => ({ site, ...projectRef.current(site) })).filter((p) => p.visible);
    const clusters = clusterPoints(points, soloId);
    const width = (s) => [...s].reduce((w, c) => w + (c > "\u2e80" ? 14 : 8), 6);
    const sides = labelSides(clusters.map((c) => ({ x: c.x, y: c.y, width: width(textOf(c.sites).title) })), hostRef.current?.clientWidth || undefined);
    const next = clusters.map((c, i) => `${c.key}:${sides[i]}`).join("|");
    clusters.forEach((c) => {
      const el = nodes.current.get(c.key);
      if (el) el.style.transform = `translate(${c.x}px, ${c.y}px)`;
    });
    if (next === signature.current) return;
    signature.current = next;
    setGroups(clusters.map((c, i) => ({ key: c.key, ids: c.sites.map((s) => s.id), side: sides[i] })));
  }, [sites, soloId, textOf]);

  useImperativeHandle(ref, () => ({ update: (project) => { projectRef.current = project; layout(); } }), [layout]);
  useLayoutEffect(layout, [layout, groups]); // new elements get their position before they are painted

  // zooming must keep working while the pointer is on a marker
  useEffect(() => {
    const host = hostRef.current;
    const forward = (e) => {
      const canvas = host.parentElement.querySelector("canvas");
      if (!canvas) return;
      e.preventDefault();
      canvas.dispatchEvent(new WheelEvent("wheel", e));
    };
    host.addEventListener("wheel", forward, { passive: false });
    return () => host.removeEventListener("wheel", forward);
  }, []);

  const byId = new Map(sites.map((s) => [s.id, s]));
  return (
    <div ref={hostRef} className={`markers${compact ? " markers--compact" : ""}`}>
      {groups.map(({ key, ids, side }) => {
        const list = ids.map((id) => byId.get(id)).filter(Boolean);
        if (!list.length) return null;
        const { used, title, sub } = textOf(list);
        const single = list.length === 1;
        const movable = single && onGrab;
        const click = () => {
          if (single) { setOpenKey(null); onSelect(ids[0]); }
          else if (onOpenCountry) onOpenCountry(list[0].countryId);
          else setOpenKey(openKey === key ? null : key);
        };
        return (
          <div
            key={key}
            ref={(el) => { if (el) nodes.current.set(key, el); else nodes.current.delete(key); }}
            data-sites={key}
            className={`marker marker--${side}${ids.includes(selectedId) ? " is-selected" : ""}${movable ? " is-movable" : ""}`}
          >
            <button
              type="button"
              className="marker__hit"
              aria-label={`${title} ${sub}`}
              aria-expanded={single || onOpenCountry ? undefined : openKey === key}
              onClick={click}
              onPointerDown={(e) => {
                if (!movable) return;
                const r = e.currentTarget.querySelector(".ring").getBoundingClientRect();
                onGrab(e.nativeEvent, ids[0], { x: r.left + r.width / 2, y: r.top + r.height / 2 });
              }}
            >
              <Ring status={worstStatus(list.map((s) => s.status))} used={used} />
              <span className="marker__label"><b>{title}</b><span>{sub}</span></span>
            </button>
            {openKey === key && !single && (
              <ul className="marker__menu">
                {list.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => { setOpenKey(null); onSelect(s.id); }}><i className={`dot dot--${s.status}`} />{pick(s.name)}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
});
MarkerLayer.displayName = "MarkerLayer";

export default MarkerLayer;
