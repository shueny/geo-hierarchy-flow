// Floating panel on the start screen: worldwide figures, or the halls of the selected site.
import { ALL_SITES, countRacks, spaceUsed } from "../data/sites";
import { useLang } from "../i18n";
import Icon from "./Icon";
import { StatusBadge } from "./ui";

const racksOf = (sites) => sites.flatMap((s) => s.rooms.flatMap((r) => r.racks));
const count = (racks, status) => racks.filter((r) => r.status === status).length;

const State = ({ racks }) => {
  const { t } = useLang();
  const status = ["critical", "warning"].find((s) => count(racks, s) > 0);
  return (
    <span className={`world-row__state is-${status ?? "normal"}`}>
      {status ? t(`world.${status}`, { n: count(racks, status) }) : t("status.normal")}
    </span>
  );
};

const Row = ({ status, title, sub, racks, onClick }) => (
  <li>
    <button type="button" className="world-row" onClick={onClick}>
      <i className={`dot dot--${status}`} />
      <span className="world-row__text"><b>{title}</b><span className="muted small">{sub}</span></span>
      <State racks={racks} />
      <Icon name="chevron" />
    </button>
  </li>
);

const WorldPanel = ({ site, onPick, onBack, onOpenHall }) => {
  const { t, pick } = useLang();
  if (site) {
    return (
      <aside className="world-panel">
        <button type="button" className="link" onClick={onBack}>‹ {t("world.title")}</button>
        <div className="world-panel__site">
          <h2>{pick(site.name)}</h2>
          <StatusBadge status={site.status}>{t(`status.${site.status}`)}</StatusBadge>
        </div>
        <p className="muted small">
          {pick(site.countryName)} · {t("count.siteDetail", { rooms: site.rooms.length, racks: countRacks(site) })} · {t("marker.space", { pct: Math.round(spaceUsed([site]) * 100) })}
        </p>
        <section className="world-box">
          <h3>{t("world.halls")}</h3>
          <ul>
            {site.rooms.map((r) => (
              <Row
                key={r.id} status={r.status} title={pick(r.name)} racks={r.racks} onClick={() => onOpenHall(r)}
                sub={t("count.roomDetail", { floor: r.floor, racks: r.racks.length })}
              />
            ))}
          </ul>
        </section>
      </aside>
    );
  }
  const racks = racksOf(ALL_SITES);
  const tiles = [
    ["world.sites", ALL_SITES.length, ""],
    ["world.racks", racks.length, ""],
    ["status.warning", count(racks, "warning"), "is-warning"],
    ["status.critical", count(racks, "critical"), "is-critical"],
  ];
  return (
    <aside className="world-panel">
      <h2>{t("world.title")}</h2>
      <section className="world-box">
        <h3>{t("world.overview")}</h3>
        <dl className="world-tiles">
          {tiles.map(([key, n, tone]) => <div key={key}><dt>{t(key)}</dt><dd className={tone}>{n}</dd></div>)}
        </dl>
      </section>
      <section className="world-box">
        <h3>{t("world.stats")}</h3>
        <ul>
          {ALL_SITES.map((s) => (
            <Row
              key={s.id} status={s.status} title={pick(s.name)} racks={racksOf([s])} onClick={() => onPick(s)}
              sub={`${pick(s.countryName)} · ${t("count.siteDetail", { rooms: s.rooms.length, racks: countRacks(s) })}`}
            />
          ))}
        </ul>
      </section>
    </aside>
  );
};

export default WorldPanel;
