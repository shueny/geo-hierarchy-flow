// Floor plan settings: give each area its range on the drawing, then stand its racks inside.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyNodeChanges, Background, BackgroundVariant, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, useViewport } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useLang } from "../i18n";
import { useDragToMap } from "../placement/useDragToMap";
import { areasOf, floorKey, floorsOf, PLAN_SITES } from "./planData";
import {
  addPart, alignRow, freeSpot, M, moveItems, placeRack, rackBox, rectFrom, removeItems, setZone, SNAP, turnRack, updatePart, zoneError,
} from "./planMath";
import { BASE_NODE, nodeTypes } from "./planNodes";

const KINDS = ["cold", "hot", "block", "door", "column"];
const FIT = { padding: 0.02, nodes: [{ id: "frame" }] };
const metres = (v) => `${+(v / M).toFixed(1)}`;

const Swatch = ({ kind }) => <i className={`fp-swatch fp-swatch--${kind}`} />;

const Editor = ({ plans }) => {
  const { t, pick } = useLang();
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const boxRef = useRef(null);
  const [siteId, setSiteId] = useState(PLAN_SITES[0].id);
  const site = PLAN_SITES.find((s) => s.id === siteId);
  const floors = floorsOf(site);
  const [floorPick, setFloor] = useState(null);
  const floor = floors.includes(floorPick) ? floorPick : floors[0];
  const key = floorKey(siteId, floor);
  const plan = plans.planOf(key);

  const areas = useMemo(() => areasOf(site, floor), [site, floor]);
  const areaOf = useCallback((rackId) => areas.find((a) => a.rackIds.includes(rackId)), [areas]);
  const rackName = (id) => areaOf(id).racks.find((r) => r.id === id).name;
  const [areaId, setAreaId] = useState(null);
  const area = areas.find((a) => a.id === areaId);
  const [picked, setPicked] = useState([]); // selected racks and parts
  const [drawing, setDrawing] = useState(null); // null | { rect: null | rect }: "mark range" mode for `area`
  const [show, setShow] = useState({ base: true, grid: true });
  const [notice, setNotice] = useState(null);
  const [rev, setRev] = useState(0); // bumped to put dragged nodes back

  const reset = () => { setAreaId(null); setPicked([]); setDrawing(null); setNotice(null); };
  const apply = (result, done) => {
    if (result.error) { setNotice({ bad: true, text: t(result.error) }); setRev((n) => n + 1); return false; }
    plans.setPlan(key, result.plan);
    setNotice(done ? { text: done } : null);
    return true;
  };
  const chooseArea = (id) => { setAreaId(id); setPicked([]); setDrawing(null); };
  const startDrawing = (id) => { setAreaId(id); setPicked([]); setNotice(null); setDrawing({ rect: null }); };
  const remove = () => {
    if (!picked.length) return;
    plans.setPlan(key, removeItems(plan, picked));
    setPicked([]);
    setNotice(null);
  };

  /* —— nodes: rebuilt from the plan; React Flow moves its own copy while dragging —— */
  const latest = useRef();
  latest.current = { apply, plan, areaOf, chooseArea };
  const built = useMemo(() => {
    const nodes = [{ id: "frame", type: "base", position: { x: BASE_NODE.x, y: BASE_NODE.y }, width: BASE_NODE.w, height: BASE_NODE.h, hidden: false, draggable: false, selectable: false, focusable: false, zIndex: -3, style: { visibility: show.base ? "visible" : "hidden", pointerEvents: "none" }, data: {} }];
    areas.forEach((a) => {
      const z = plan.zones[a.id];
      if (!z || (drawing?.rect && a.id === areaId)) return;
      nodes.push({ id: `zone:${a.id}`, type: "zone", position: { x: z.x, y: z.y }, draggable: false, selectable: false, focusable: false, zIndex: -2, style: { pointerEvents: "none" },
        data: { w: z.w, h: z.h, active: a.id === areaId, label: `${pick(a.name)}・${t("plan.racksN", { n: a.racks.length })}`, onPick: () => latest.current.chooseArea(a.id) } });
    });
    if (drawing?.rect) {
      const r = drawing.rect;
      nodes.push({ id: "draft", type: "zone", position: { x: r.x, y: r.y }, draggable: false, selectable: false, zIndex: 5, data: { w: r.w, h: r.h, active: true, error: !!zoneError(plan, areaId, r) } });
    }
    plan.parts.forEach((p) => nodes.push({
      id: p.id, type: "part", position: { x: p.x, y: p.y }, width: p.w, height: p.h, zIndex: p.kind === "column" || p.kind === "door" ? 2 : 0,
      data: { ...p, label: p.kind === "column" ? "" : p.name || t(`plan.part.${p.kind}`), onResize: (r) => latest.current.apply(updatePart(latest.current.plan, p.id, { x: r.x, y: r.y, w: Math.round(r.w / SNAP) * SNAP, h: Math.round(r.h / SNAP) * SNAP }, latest.current.areaOf)) },
    }));
    areas.forEach((a) => a.racks.forEach(({ id, name }) => {
      const at = plan.racks[id];
      if (!at) return;
      const { w, h } = rackBox(at);
      nodes.push({ id, type: "rack", position: { x: at.x, y: at.y }, zIndex: 3, data: { w, h, rot: at.rot, label: name } });
    }));
    return nodes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, areas, areaId, drawing, show.base, t, pick, rev]);
  const [nodes, setNodes] = useState(built);
  useEffect(() => setNodes((old) => {
    // keep the measured sizes: React Flow counts an unmeasured node as inside every selection box
    const sizes = new Map(old.map((n) => [n.id, n.measured]));
    return built.map((n) => ({ ...n, measured: sizes.get(n.id), selected: picked.includes(n.id) }));
  }), [built, picked]);

  const onNodesChange = (changes) => {
    setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== "remove" && c.type !== "select"), ns));
    const selects = changes.filter((c) => c.type === "select");
    if (selects.length) {
      setPicked((ids) => {
        const next = new Set(ids);
        selects.forEach((c) => (c.selected ? next.add(c.id) : next.delete(c.id)));
        return next.size === ids.length && ids.every((id) => next.has(id)) ? ids : [...next];
      });
    }
    // the end of a drag, or a step with the arrow keys
    const moves = Object.fromEntries(changes.filter((c) => c.type === "position" && c.dragging === false && c.position && !c.resizing).map((c) => [c.id, c.position]));
    const items = [...Object.entries(plan.racks).map(([id, r]) => ({ id, ...r })), ...plan.parts];
    if (items.some((i) => moves[i.id] && (moves[i.id].x !== i.x || moves[i.id].y !== i.y))) apply(moveItems(plan, moves, areaOf));
  };

  /* —— dragging racks and parts in from the left —— */
  const at = useCallback((x, y) => {
    const r = boxRef.current.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? flow.screenToFlowPosition({ x, y }, { snapToGrid: false }) : null;
  }, [flow]);
  const partId = () => `p${Date.now().toString(36)}${plan.parts.length}`;
  const drop = (id, point) => {
    if (!point) { setNotice({ text: t("plan.missed") }); return; }
    if (KINDS.includes(id)) {
      const pid = partId();
      if (apply(addPart(plan, pid, id, point, areaOf))) { setAreaId(null); setPicked([pid]); }
      return;
    }
    if (apply(placeRack(plan, areaOf(id), id, { x: point.x - 0.3 * M, y: point.y - 0.6 * M }))) setPicked([id]);
  };
  const { drag, grab } = useDragToMap({ pick: at, onDrop: drop });
  const dragged = useRef(false); // a drag that ends on its own button must not also count as a click
  if (drag) dragged.current = true;
  const press = (e, id) => { dragged.current = false; grab(e.nativeEvent, id); };
  const click = (fn) => () => { if (!dragged.current) fn(); };
  const addInView = (kind) => {
    const r = boxRef.current.getBoundingClientRect();
    drop(kind, at(r.left + r.width / 2, r.top + r.height / 2));
  };
  const addRack = (a, id) => {
    const spot = freeSpot(plan, a, id);
    if (spot) { if (apply(placeRack(plan, a, id, spot))) setPicked([id]); } else setNotice({ bad: true, text: t("plan.full") });
  };

  /* —— marking a range —— */
  const start = useRef(null);
  const drawTo = (e) => rectFrom(start.current, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false }));
  const drawDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setNotice(null);
    start.current = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false });
  };
  const drawUp = (e) => {
    if (!start.current) return;
    const r = drawTo(e);
    start.current = null;
    if (!r.w && !r.h) { setDrawing({ rect: null }); return; } // a plain click
    const result = setZone(plan, area, r);
    if (apply(result, result.returned ? t("plan.returned", { n: result.returned }) : t("plan.marked", { name: pick(area.name) }))) setDrawing(null);
    else setDrawing({ rect: null });
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.("input, select, textarea")) return;
      if (e.key === "Escape") { start.current = null; setDrawing(null); }
      if ((e.key === "Delete" || e.key === "Backspace") && picked.length) { e.preventDefault(); remove(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // another floor starts with the whole drawing in view
  useEffect(() => { const id = requestAnimationFrame(() => flow.fitView(FIT)); return () => cancelAnimationFrame(id); }, [key, flow]);

  const one = picked.length === 1 ? picked[0] : null;
  const part = one && plan.parts.find((p) => p.id === one);
  const rackAt = one && plan.racks[one];
  const placedIn = (a) => a.rackIds.filter((id) => plan.racks[id]).length;
  const where = `${pick(site.name)}・${floor}`;

  return (
    <div className="fp">
      <aside className="fp-side">
        <label className="fp-field"><span>{t("plan.site")}</span>
          <select value={siteId} onChange={(e) => { setSiteId(e.target.value); setFloor(null); reset(); }}>
            {PLAN_SITES.map((s) => <option key={s.id} value={s.id}>{pick(s.name)}</option>)}
          </select>
        </label>
        <div className="fp-field"><span>{t("plan.floor")}</span>
          <div className="fp-floors" role="group" aria-label={t("plan.floor")}>
            {floors.map((f) => <button key={f} type="button" aria-pressed={f === floor} onClick={() => { setFloor(f); reset(); }}>{f}</button>)}
          </div>
        </div>
        <h3>{t("plan.areas")}</h3>
        <ul className="fp-areas">
          {areas.map((a) => {
            const zone = plan.zones[a.id];
            const waiting = a.racks.filter((r) => !plan.racks[r.id]);
            return (
              <li key={a.id} className={`fp-area${a.id === areaId ? " is-active" : ""}`}>
                <div className="fp-area__head">
                  <button type="button" className="fp-area__name" aria-pressed={a.id === areaId} onClick={() => chooseArea(a.id)}>
                    <Swatch kind="zone" />{floor}・{pick(a.name)}
                  </button>
                  <span className={`badge badge--${zone ? "normal" : "warning"}`}>{t(zone ? "plan.isMarked" : "plan.notMarked")}</span>
                  <button type="button" className="fp-btn fp-btn--sm" onClick={() => startDrawing(a.id)}>{t(zone ? "plan.remark" : "plan.mark")}</button>
                </div>
                <div className="muted small">{t("plan.rackCount", { n: a.racks.length, placed: placedIn(a) })}</div>
                {waiting.length > 0 && (
                  <div className="fp-chips">
                    {waiting.map((r) => (
                      <button
                        key={r.id} type="button" className="fp-chip" disabled={!zone} title={t(zone ? "plan.chipHint" : "plan.noZone")}
                        onPointerDown={(e) => press(e, r.id)} onClick={click(() => addRack(a, r.id))}
                      >{r.name}</button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <h3>{t("plan.parts")}</h3>
        <div className="fp-parts">
          {KINDS.map((k) => (
            <button key={k} type="button" title={t("plan.partHint")} onPointerDown={(e) => press(e, k)} onClick={click(() => addInView(k))}>
              <Swatch kind={k} />＋ {t(`plan.part.${k}`)}
            </button>
          ))}
        </div>
      </aside>

      <section className="fp-main">
        <div className="fp-tools">
          <button type="button" className="fp-btn" aria-pressed={!drawing} onClick={() => setDrawing(null)}>{t("plan.select")}</button>
          <button type="button" className="fp-btn" aria-pressed={!!drawing} disabled={!area} title={area ? undefined : t("plan.pickArea")} onClick={() => startDrawing(areaId)}>{t("plan.mark")}</button>
          <button type="button" className="fp-btn" disabled={picked.length < 2} onClick={() => apply(alignRow(plan, picked, areaOf))}>{t("plan.align")}</button>
          <button type="button" className="fp-btn" disabled={!picked.length} onClick={remove}>{t("plan.takeOff")}</button>
          <label><input type="checkbox" checked={show.base} onChange={(e) => setShow({ ...show, base: e.target.checked })} />{t("plan.showBase")}</label>
          <label><input type="checkbox" checked={show.grid} onChange={(e) => setShow({ ...show, grid: e.target.checked })} />{t("plan.showGrid")}</label>
          <span className="spacer" />
          <button type="button" className="fp-btn" aria-label={t("plan.zoomOut")} onClick={() => flow.zoomOut()}>−</button>
          <span className="fp-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="fp-btn" aria-label={t("plan.zoomIn")} onClick={() => flow.zoomIn()}>＋</button>
          <button type="button" className="fp-btn" onClick={() => flow.fitView(FIT)}>{t("plan.fit")}</button>
        </div>
        <p className={`fp-hint${notice?.bad ? " is-bad" : ""}`} role="status">
          {notice?.text ?? (drawing ? t("plan.drawHint", { name: pick(area.name) }) : t("plan.selectHint"))}
        </p>
        <div ref={boxRef} className={`fp-canvas${drag ? " is-dropping" : ""}`}>
          <ReactFlow
            nodes={nodes} edges={[]} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
            onNodeClick={(e, n) => {
              setAreaId(null);
              // React Flow keeps a group selected when one of it is clicked; here a plain click means just this one
              if (n.selectable !== false && !e.shiftKey && !e.metaKey && !e.ctrlKey) setPicked([n.id]);
            }} onPaneClick={() => { setAreaId(null); setNotice(null); }}
            snapToGrid snapGrid={[SNAP, SNAP]} fitView fitViewOptions={FIT} minZoom={0.2} maxZoom={4}
            selectionOnDrag selectionMode={SelectionMode.Partial} panOnDrag={[1, 2]} multiSelectionKeyCode={["Meta", "Control", "Shift"]} selectionKeyCode={null}
            deleteKeyCode={null} nodesConnectable={false} elevateNodesOnSelect={false}
          >
            {show.grid && <Background variant={BackgroundVariant.Lines} gap={0.6 * M} color="#e9edf3" />}
          </ReactFlow>
          {drawing && (
            <div
              className="fp-draw" onPointerDown={drawDown} onPointerUp={drawUp} onPointerCancel={() => { start.current = null; setDrawing({ rect: null }); }}
              onPointerMove={(e) => { if (start.current) setDrawing({ rect: drawTo(e) }); }}
            />
          )}
        </div>
        <div className="fp-legend">
          {["rack", "zone", "aisle", "block", "door", "column"].map((k) => <span key={k}><Swatch kind={k} />{t(`plan.legend.${k}`)}</span>)}
        </div>
      </section>

      <aside className="fp-props">
        {area && (
          <>
            <h2>{where}・{pick(area.name)}</h2>
            <dl>
              <dt>{t("plan.areaName")}</dt><dd>{pick(area.name)}</dd>
              <dt>{t("plan.range")}</dt><dd>{plan.zones[area.id] ? `${metres(plan.zones[area.id].w)} × ${metres(plan.zones[area.id].h)} m` : t("plan.notMarked")}</dd>
              <dt>{t("plan.racks")}</dt><dd>{t("plan.rackCountShort", { n: area.racks.length, placed: placedIn(area) })}</dd>
            </dl>
            <button type="button" className="fp-btn fp-btn--primary" onClick={() => startDrawing(area.id)}>{t(plan.zones[area.id] ? "plan.remark" : "plan.mark")}</button>
          </>
        )}
        {rackAt && (
          <>
            <h2>{t("plan.rack")} {rackName(one)}</h2>
            <dl>
              <dt>{t("plan.area")}</dt><dd>{pick(areaOf(one).name)}</dd>
              <dt>{t("plan.position")}</dt><dd>{metres(rackAt.x)}, {metres(rackAt.y)} m</dd>
              <dt>{t("plan.front")}</dt><dd>{t(`plan.front.${rackAt.rot}`)}</dd>
            </dl>
            <button type="button" className="fp-btn" onClick={() => apply(turnRack(plan, areaOf(one), one))}>{t("plan.turn")}</button>
          </>
        )}
        {part && (
          <>
            <h2>{t(`plan.part.${part.kind}`)}</h2>
            <dl>
              <dt>{t("plan.position")}</dt><dd>{metres(part.x)}, {metres(part.y)} m</dd>
              <dt>{t("plan.size")}</dt><dd>{metres(part.w)} × {metres(part.h)} m</dd>
            </dl>
            {part.kind === "block" && (
              <label className="fp-field"><span>{t("plan.blockName")}</span>
                <input value={part.name ?? ""} maxLength={20} onChange={(e) => apply(updatePart(plan, part.id, { name: e.target.value }, areaOf))} />
              </label>
            )}
            {part.kind === "door" && <button type="button" className="fp-btn" onClick={() => apply(updatePart(plan, part.id, { rot: (part.rot + 1) % 4 }, areaOf))}>{t("plan.turn")}</button>}
          </>
        )}
        {picked.length > 1 && <h2>{t("plan.selected", { n: picked.length })}</h2>}
        {!area && !picked.length && <><h2>{where}</h2><p className="muted">{t("plan.nothing")}</p></>}
      </aside>

      {drag && (
        <div className={`fp-ghost${drag.point ? "" : " is-off"}`} style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
          <span>{KINDS.includes(drag.id) ? t(`plan.part.${drag.id}`) : rackName(drag.id)}</span>
        </div>
      )}
    </div>
  );
};

const FloorPlanEditor = (props) => <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;

export default FloorPlanEditor;
