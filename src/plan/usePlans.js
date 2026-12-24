// Draft and saved floor plans. Edits stay in the draft until Save; Cancel returns to the saved state.
// Demo storage is this browser; a real app would load and save here instead.
import { useCallback, useEffect, useMemo, useState } from "react";
import { countChanges } from "./planMath";
import { seedPlan, upgradePlan } from "./planData";

const KEY = "geo-hierarchy-flow.plans";

const read = () => {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY));
    const ok = v && typeof v.plans === "object" && v.plans && Object.values(v.plans).every((p) => p?.zones && p?.racks && Array.isArray(p?.parts));
    return ok ? { ...v, plans: Object.fromEntries(Object.entries(v.plans).map(([key, p]) => [key, upgradePlan(key, p)])) } : { plans: {}, at: null };
  } catch {
    return { plans: {}, at: null };
  }
};

export const usePlans = () => {
  const [saved, setSaved] = useState(read);
  const [draft, setDraft] = useState({}); // only floors that were touched

  const planOf = useCallback((key) => draft[key] ?? saved.plans[key] ?? seedPlan(key), [draft, saved]);
  const setPlan = useCallback((key, plan) => setDraft((d) => ({ ...d, [key]: plan })), []);
  const changes = useMemo(
    () => Object.entries(draft).reduce((n, [key, plan]) => n + countChanges(saved.plans[key] ?? seedPlan(key), plan), 0),
    [draft, saved],
  );
  const save = () => {
    const next = { plans: { ...saved.plans, ...draft }, at: new Date().toISOString() };
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { return false; }
    setSaved(next);
    setDraft({});
    return true;
  };
  const cancel = () => setDraft({});

  useEffect(() => {
    if (!changes) return undefined;
    const warn = (e) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes]);

  return { planOf, setPlan, changes, save, cancel, savedAt: saved.at };
};
