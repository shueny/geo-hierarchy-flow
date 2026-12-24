// Layout D: settings for everything the maps and plans show, one tab each.
import { useId, useState } from "react";
import { useLang } from "../i18n";
import PlacementLayout from "../placement/PlacementLayout";
import FloorPlanEditor from "../plan/FloorPlanEditor";
import TopologyEditor from "../topology/TopologyEditor";

const TABS = ["sites", "plan", "network"];

const SettingsLayout = ({ plans, topology }) => {
  const { t, lang } = useLang();
  const id = useId();
  const [tab, setTab] = useState("sites");
  const [message, setMessage] = useState(null);
  const step = (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length];
    setTab(next);
    document.getElementById(`${id}-${next}`).focus();
  };
  const store = { plan: plans, network: topology }[tab]; // the tabs that save with the buttons below
  const at = store?.savedAt && new Date(store.savedAt).toLocaleString(lang === "zh" ? "zh-TW" : "en", { dateStyle: "short", timeStyle: "short" });
  return (
    <section className="settings">
      <div className="tabs" role="tablist" aria-label={t("layout.D")}>
        {TABS.map((k) => (
          <button
            key={k} id={`${id}-${k}`} type="button" role="tab" aria-selected={k === tab} aria-controls={`${id}-panel`}
            tabIndex={k === tab ? 0 : -1} onClick={() => { setTab(k); setMessage(null); }} onKeyDown={step}
          >{t(`settings.${k}`)}</button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
        {tab === "sites" && <PlacementLayout />}
        {tab === "plan" && <FloorPlanEditor plans={plans} />}
        {tab === "network" && <TopologyEditor store={topology} />}
      </div>
      {store && (
        <footer className="settings__foot">
          <span role="status">{store.changes ? t("settings.unsaved", { n: store.changes }) : message ?? t("settings.clean")}</span>
          <span>{at ? t("settings.savedAt", { at }) : t("settings.neverSaved")}</span>
          <span className="spacer" />
          <button type="button" className="fp-btn fp-btn--grey" disabled={!store.changes} onClick={() => { store.cancel(); setMessage(t("settings.cancelled")); }}>{t("settings.cancel")}</button>
          <button type="button" className="fp-btn fp-btn--primary" disabled={!store.changes} onClick={() => setMessage(t(store.save() ? "settings.saved" : "settings.saveFailed"))}>{t("settings.save")}</button>
        </footer>
      )}
    </section>
  );
};

export default SettingsLayout;
