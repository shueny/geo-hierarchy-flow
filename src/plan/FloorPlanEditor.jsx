// Floor plan settings: size the room, give each area its range, name groups of rack cells, stand the racks.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyNodeChanges, Background, BackgroundVariant, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, useViewport } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useLang } from "../i18n";
import { useDragToMap } from "../placement/useDragToMap";
import { areasOf, floorKey, floorsOf, PLAN_SITES } from "./planData";
import {
  addGroup, addPart, alignRow, CELL, cellOf, freeSpot, gridCount, groupFrom, M, moveItems, placeRack, rackBox, rectFrom, removeItems, setFloor as resizeFloor, setZone,
  sizePart, turnRack, units, updateGroup, updatePart, zoneError,
} from "./planMath";
import { frameOf, nodeTypes } from "./planNodes";

const KINDS = ["cold", "hot", "block", "door", "column"];
const FIT = { padding: 0.02, nodes: [{ id: "frame" }] };
const metres = (v) => `${+(v / M).toFixed(2)}`;

const MAX_IMAGE = 1.5e6; // browser storage holds about 5 MB in all; a real app would upload the file

// A number or name that is applied on Enter or when leaving the field, and falls back when refused.
const Field = ({ label, value, onCommit, ...input }) => {
  const [text, setText] = useState(null);
  const commit = () => { if (text !== null && text !== String(value)) onCommit(text); setText(null); };
  return (
    <label className="fp-row"><span>{label}</span>
      <input {...input} value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setText(null); }} />
    </label>
  );
};

const numberOf = (plan, id) => { const c = cellOf(plan, id); return c && `${c.group.name}${c.number}`; };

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
  const [pickedIds, setPicked] = useState([]); // selected racks, parts or one group
  // only what is still on the plan: Cancel or a new range can take a selected item away
  const picked = useMemo(
    () => pickedIds.filter((id) => plan.racks[id] || plan.parts.some((p) => p.id === id) || plan.groups.some((g) => g.id === id)),
    [pickedIds, plan],
  );
  const [drawing, setDrawing] = useState(null); // null | { kind, rect: null | rect }: drawing mode for `area`; kind "zone" | "group"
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
  const startDrawing = (id, kind = "zone") => { setAreaId(id); setPicked([]); setNotice(null); setDrawing({ kind, rect: null }); };
  const remove = () => {
    if (!picked.length) return;
    plans.setPlan(key, removeItems(plan, picked));
    setPicked([]);
    setNotice(null);
  };

  /* —— nodes: rebuilt from the plan; React Flow moves its own copy while dragging —— */
  const latest = useRef();
  latest.current = { apply, plan, areaOf, chooseArea };
  const demo = plan.floor.base === "demo";
  const built = useMemo(() => {
    const frame = frameOf(plan.floor);
    const nodes = [{ id: "frame", type: "base", position: { x: frame.x, y: frame.y }, width: frame.w, height: frame.h, draggable: false, selectable: false, focusable: false, zIndex: -3, style: { visibility: show.base || !demo ? "visible" : "hidden", pointerEvents: "none" }, data: { floor: plan.floor, grid: show.grid } }];
    areas.forEach((a) => {
      const z = plan.zones[a.id];
      if (!z || (drawing?.kind === "zone" && drawing.rect && a.id === areaId)) return;
      nodes.push({ id: `zone:${a.id}`, type: "zone", position: { x: z.x, y: z.y }, draggable: false, selectable: false, focusable: false, zIndex: -2, style: { pointerEvents: "none" },
        data: { w: z.w, h: z.h, active: a.id === areaId, label: `${pick(a.name)}・${t("plan.racksN", { n: a.racks.length })}`, onPick: () => latest.current.chooseArea(a.id) } });
    });
    if (drawing?.rect) {
      const g = drawing.kind === "group" && groupFrom(drawing.rect);
      const r = g ? { ...drawing.rect, w: Math.max(1, g.cols) * CELL.w, h: Math.max(1, g.rows) * CELL.h } : drawing.rect;
      nodes.push({ id: "draft", type: "zone", position: { x: r.x, y: r.y }, draggable: false, selectable: false, zIndex: 5, data: { w: r.w, h: r.h, active: true, error: drawing.kind === "zone" && !!zoneError(plan, areaId, r), label: g ? t("plan.cells", { cols: g.cols, rows: g.rows, n: g.cols * g.rows }) : undefined } });
    }
    // racks in a group are its children, so they travel with it while it is dragged
    plan.groups.forEach((g) => nodes.push({
      id: g.id, type: "rackGroup", position: { x: g.x, y: g.y }, selectable: false, focusable: false, dragHandle: ".fp-group__name", zIndex: 1, style: { pointerEvents: "none" },
      data: { ...g, active: picked.includes(g.id) },
    }));
    plan.parts.forEach((p) => nodes.push({
      id: p.id, type: "part", position: { x: p.x, y: p.y }, width: p.w, height: p.h, zIndex: p.kind === "column" || p.kind === "door" ? 2 : 0,
      data: { ...p, label: p.kind === "column" ? "" : p.name || t(`plan.part.${p.kind}`), onResize: (r) => latest.current.apply(updatePart(latest.current.plan, p.id, { x: r.x, y: r.y, w: Math.max(CELL.w, Math.round(r.w / latest.current.plan.floor.grid) * latest.current.plan.floor.grid), h: Math.max(CELL.w, Math.round(r.h / latest.current.plan.floor.grid) * latest.current.plan.floor.grid) }, latest.current.areaOf)) },
    }));
    areas.forEach((a) => a.racks.forEach(({ id, name }) => {
      const at = plan.racks[id];
      if (!at) return;
      const { w, h } = rackBox(at);
      const cell = cellOf(plan, id);
      nodes.push({
        id, type: "rack", parentId: cell?.group.id, position: { x: at.x - (cell?.group.x ?? 0), y: at.y - (cell?.group.y ?? 0) }, zIndex: 3, style: { pointerEvents: "all" },
        data: { w, h, rot: at.rot, label: name, number: numberOf(plan, id) },
      });
    }));
    return nodes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, areas, areaId, drawing, show, picked, t, pick, rev]);
  const [nodes, setNodes] = useState(built);
  useEffect(() => setNodes((old) => {
    // keep the measured sizes: React Flow counts an unmeasured node as inside every selection box
    const sizes = new Map(old.map((n) => [n.id, n.measured]));
    return built.map((n) => ({ ...n, measured: sizes.get(n.id) && n.width ? { width: n.width, height: n.height } : sizes.get(n.id), selected: picked.includes(n.id) }));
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
    const moves = Object.fromEntries(changes.filter((c) => c.type === "position" && c.dragging === false && c.position && !c.resizing).map((c) => {
      const from = plan.racks[c.id] && cellOf(plan, c.id)?.group; // a child's position counts from its group
      return [c.id, { x: c.position.x + (from?.x ?? 0), y: c.position.y + (from?.y ?? 0) }];
    }));
    const items = [...plan.groups, ...Object.entries(plan.racks).map(([id, r]) => ({ id, ...r })), ...plan.parts];
    if (items.some((i) => moves[i.id] && (moves[i.id].x !== i.x || moves[i.id].y !== i.y))) {
      const [id, ...more] = Object.keys(moves);
      if (!more.length && plan.racks[id]) standRack(id, { ...plan.racks[id], ...moves[id] });
      else apply(moveItems(plan, moves, areaOf));
    } else if (Object.keys(moves).length) setRev((n) => n + 1); // put back what a preview had moved
  };

  // one rack to one spot; racks already there make room to the right
  const standRack = (id, spot) => {
    const result = placeRack(plan, areaOf(id), id, spot);
    return apply(result, result.pushed ? t("plan.pushed", { n: result.pushed }) : undefined);
  };
  // while a rack is carried, the others already show where they would end up
  const preview = (id, spot) => {
    const next = (spot && placeRack(plan, areaOf(id), id, spot).plan) || plan;
    setNodes((ns) => ns.map((n) => {
      if (n.type !== "rack" || n.id === id) return n;
      const from = plan.groups.find((g) => g.id === n.parentId);
      const x = next.racks[n.id].x - (from?.x ?? 0);
      return n.position.x === x ? n : { ...n, position: { ...n.position, x }, data: { ...n.data, number: numberOf(next, n.id) } };
    }));
  };
  const absolute = (node) => {
    const from = plan.groups.find((g) => g.id === node.parentId);
    return { ...plan.racks[node.id], x: node.position.x + (from?.x ?? 0), y: node.position.y + (from?.y ?? 0) };
  };

  /* —— dragging racks and parts in from the left —— */
  const at = useCallback((x, y) => {
    const r = boxRef.current.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? flow.screenToFlowPosition({ x, y }, { snapToGrid: false }) : null;
  }, [flow]);
  const newId = (prefix) => `${prefix}${Date.now().toString(36)}${plan.parts.length + plan.groups.length}`;
  const fromPointer = (point) => ({ x: point.x - CELL.w / 2, y: point.y - CELL.h / 2 });
  const drop = (id, point) => {
    if (!point) { setNotice({ text: t("plan.missed") }); return; }
    if (KINDS.includes(id)) {
      const pid = newId("p");
      if (apply(addPart(plan, pid, id, point, areaOf))) { setAreaId(null); setPicked([pid]); }
      return;
    }
    if (standRack(id, fromPointer(point))) setPicked([id]);
  };
  const { drag, grab } = useDragToMap({ pick: at, onDrop: drop });
  const dragged = useRef(false); // a drag that ends on its own button must not also count as a click
  if (drag) dragged.current = true;
  const carried = drag && !KINDS.includes(drag.id) ? drag : null;
  useEffect(() => {
    if (!carried) return undefined;
    preview(carried.id, carried.point && fromPointer(carried.point));
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carried?.id, carried?.point?.x, carried?.point?.y]);
  const carrying = !!carried;
  useEffect(() => (carrying ? () => setRev((n) => n + 1) : undefined), [carrying]); // let go or cancelled: back to the plan
  const press = (e, id) => { dragged.current = false; grab(e.nativeEvent, id); };
  const click = (fn) => () => { if (!dragged.current) fn(); };
  const addInView = (kind) => {
    const r = boxRef.current.getBoundingClientRect();
    drop(kind, at(r.left + r.width / 2, r.top + r.height / 2));
  };
  const addRack = (a, id) => {
    const spot = freeSpot(plan, a, id);
    if (spot) { if (standRack(id, spot)) setPicked([id]); } else setNotice({ bad: true, text: t("plan.full") });
  };

  /* —— marking a range —— */
  const start = useRef(null);
  const drawTo = (e) => rectFrom(plan, start.current, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false }));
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
    if (!r.w && !r.h) { setDrawing({ ...drawing, rect: null }); return; } // a plain click
    if (drawing.kind === "group") {
      const id = newId("g");
      const made = addGroup(plan, id, area, r, areaOf);
      if (apply(made, made.plan && t("plan.groupMade", { name: made.plan.groups.at(-1).name }))) { setDrawing(null); setAreaId(null); setPicked([id]); } else setDrawing({ ...drawing, rect: null });
      return;
    }
    const result = setZone(plan, area, r);
    if (apply(result, result.returned ? t("plan.returned", { n: result.returned }) : t("plan.marked", { name: pick(area.name) }))) setDrawing(null);
    else setDrawing({ ...drawing, rect: null });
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
  // (by bounds, not by node: React Flow still holds the old frame at this point)
  const { w: roomW, h: roomH } = plan.floor;
  const fit = useCallback(() => {
    const f = frameOf({ w: roomW, h: roomH });
    flow.fitBounds({ x: f.x, y: f.y, width: f.w, height: f.h }, { padding: 0.02 });
  }, [flow, roomW, roomH]);
  useEffect(() => { const id = requestAnimationFrame(fit); return () => cancelAnimationFrame(id); }, [key, fit]);

  const one = picked.length === 1 ? picked[0] : null;
  const part = one && plan.parts.find((p) => p.id === one);
  const rackAt = one && plan.racks[one];
  const cell = rackAt && cellOf(plan, one);
  const group = one && plan.groups.find((g) => g.id === one);
  const total = areas.reduce((n, a) => n + a.racks.length, 0);
  const marked = areas.filter((a) => plan.zones[a.id]).length;
  const standing = Object.keys(plan.racks).length;
  const { cols, rows } = gridCount(plan.floor);
  const steps = [
    [t("plan.step.grid", { cols, rows }), true],
    [t("plan.step.areas", { n: marked, all: areas.length }), marked === areas.length],
    [t("plan.step.groups", { n: plan.groups.length }), plan.groups.length > 0],
    [t("plan.step.racks", { n: standing, all: total }), standing === total],
    [t("plan.step.parts", { n: plan.parts.length }), plan.parts.length > 0],
  ];
  const nextStep = steps.findIndex(([, done]) => !done);
  const size = (change) => (text) => apply(resizeFloor(plan, change(units(Number(text)))));
  const upload = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/svg+xml"].includes(file.type)) { setNotice({ bad: true, text: t("plan.badImage") }); return; }
    if (file.size > MAX_IMAGE) { setNotice({ bad: true, text: t("plan.bigImage") }); return; }
    const reader = new FileReader();
    reader.onload = () => apply(resizeFloor(latest.current.plan, { image: reader.result }), t("plan.imageSet"));
    reader.readAsDataURL(file);
  };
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
        <ol className="fp-steps">
          {steps.map(([text, done], i) => <li key={i} className={done ? "is-done" : i === nextStep ? "is-next" : undefined}>{text}</li>)}
        </ol>
        <div className="fp-tools">
          <button type="button" className="fp-btn" aria-pressed={!drawing} onClick={() => setDrawing(null)}>{t("plan.select")}</button>
          <button type="button" className="fp-btn" aria-pressed={drawing?.kind === "zone"} disabled={!area} title={area ? undefined : t("plan.pickArea")} onClick={() => startDrawing(areaId)}>{t("plan.mark")}</button>
          <button
            type="button" className="fp-btn" aria-pressed={drawing?.kind === "group"} disabled={!area || !plan.zones[area.id]}
            title={!area ? t("plan.pickArea") : plan.zones[area.id] ? undefined : t("plan.noZone")} onClick={() => startDrawing(areaId, "group")}
          >{t("plan.addGroup")}</button>
          <button type="button" className="fp-btn" disabled={picked.length < 2 || !!group} onClick={() => apply(alignRow(plan, picked, areaOf))}>{t("plan.align")}</button>
          <button type="button" className="fp-btn" disabled={!picked.length} onClick={remove}>{t("plan.takeOff")}</button>
          {demo && <label><input type="checkbox" checked={show.base} onChange={(e) => setShow({ ...show, base: e.target.checked })} />{t("plan.showBase")}</label>}
          <label><input type="checkbox" checked={show.grid} onChange={(e) => setShow({ ...show, grid: e.target.checked })} />{t("plan.showGrid")}</label>
          <span className="spacer" />
          <button type="button" className="fp-btn" aria-label={t("plan.zoomOut")} onClick={() => flow.zoomOut()}>−</button>
          <span className="fp-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="fp-btn" aria-label={t("plan.zoomIn")} onClick={() => flow.zoomIn()}>＋</button>
          <button type="button" className="fp-btn" onClick={fit}>{t("plan.fit")}</button>
        </div>
        <p className={`fp-hint${notice?.bad ? " is-bad" : ""}`} role="status">
          {notice?.text ?? (drawing ? t(drawing.kind === "group" ? "plan.groupHint" : "plan.drawHint", { name: pick(area.name) }) : t("plan.selectHint"))}
        </p>
        <div ref={boxRef} className={`fp-canvas${drag ? " is-dropping" : ""}`}>
          <ReactFlow
            nodes={nodes} edges={[]} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
            onNodeDrag={(_, n, all) => { if (n.type === "rack" && all.length === 1) preview(n.id, absolute(n)); }}
            onNodeClick={(e, n) => {
              setAreaId(null);
              // React Flow keeps a group selected when one of it is clicked; here a plain click means just this one
              if ((n.type === "rackGroup" || n.selectable !== false) && !e.shiftKey && !e.metaKey && !e.ctrlKey) setPicked([n.id]);
            }} onPaneClick={() => { setAreaId(null); setNotice(null); }}
            snapToGrid snapGrid={[plan.floor.grid, plan.floor.grid]} fitView fitViewOptions={FIT} minZoom={0.2} maxZoom={4}
            selectionOnDrag selectionMode={SelectionMode.Partial} panOnDrag={[1, 2]} multiSelectionKeyCode={["Meta", "Control", "Shift"]} selectionKeyCode={null}
            deleteKeyCode={null} nodesConnectable={false} elevateNodesOnSelect={false}
          >
            {show.grid && demo && <Background variant={BackgroundVariant.Lines} gap={plan.floor.grid} color="#e9edf3" />}
          </ReactFlow>
          {drawing && (
            <div
              className="fp-draw" onPointerDown={drawDown} onPointerUp={drawUp} onPointerCancel={() => { start.current = null; setDrawing({ ...drawing, rect: null }); }}
              onPointerMove={(e) => { if (start.current) setDrawing({ ...drawing, rect: drawTo(e) }); }}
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
            {plan.zones[area.id] && (
              <>
                <h3>{t("plan.groups")}</h3>
                <div className="fp-chips">
                  {plan.groups.filter((g) => g.areaId === area.id).map((g) => (
                    <button key={g.id} type="button" className="fp-chip" onClick={() => { setAreaId(null); setPicked([g.id]); }}>{g.name}・{t("plan.cellsN", { n: g.cols * g.rows })}</button>
                  ))}
                  <button type="button" className="fp-btn fp-btn--add" onClick={() => startDrawing(area.id, "group")}>＋ {t("plan.addGroup")}</button>
                </div>
              </>
            )}
          </>
        )}
        {group && (
          <>
            <h2>{t("plan.group")} {group.name}</h2>
            <Field key={`n${group.id}`} label={t("plan.groupName")} value={group.name} maxLength={8} onCommit={(v) => apply(updateGroup(plan, group.id, { name: v.trim() }, areaOf))} />
            <Field key={`c${group.id}`} label={t("plan.cols")} type="number" min="1" value={group.cols} onCommit={(v) => apply(updateGroup(plan, group.id, { cols: Math.max(1, Math.round(Number(v)) || 1) }, areaOf))} />
            <Field key={`r${group.id}`} label={t("plan.rows")} type="number" min="1" value={group.rows} onCommit={(v) => apply(updateGroup(plan, group.id, { rows: Math.max(1, Math.round(Number(v)) || 1) }, areaOf))} />
            <dl>
              <dt>{t("plan.numbers")}</dt><dd>{group.name}1 – {group.name}{group.cols * group.rows}</dd>
              <dt>{t("plan.racks")}</dt><dd>{t("plan.rackN", { n: Object.keys(plan.racks).filter((id) => cellOf(plan, id)?.group.id === group.id).length })}</dd>
              <dt>{t("plan.position")}</dt><dd>{metres(group.x)}, {metres(group.y)} m</dd>
            </dl>
            <p className="muted small">{t("plan.groupNote")}</p>
          </>
        )}
        {rackAt && (
          <>
            <h2>{t("plan.rack")} {rackName(one)}</h2>
            <dl>
              <dt>{t("plan.number")}</dt><dd>{numberOf(plan, one) ?? t("plan.noNumber")}</dd>
              <dt>{t("plan.area")}</dt><dd>{pick(areaOf(one).name)}</dd>
              <dt>{t("plan.position")}</dt><dd>{metres(rackAt.x)}, {metres(rackAt.y)} m</dd>
              <dt>{t("plan.front")}</dt><dd>{t(`plan.front.${rackAt.rot}`)}</dd>
            </dl>
            <button type="button" className="fp-btn" onClick={() => apply(turnRack(plan, areaOf(one), one))}>{t(cell ? "plan.flip" : "plan.turn")}</button>
          </>
        )}
        {part && (
          <>
            <h2>{t(`plan.part.${part.kind}`)}</h2>
            <dl>
              <dt>{t("plan.position")}</dt><dd>{metres(part.x)}, {metres(part.y)} m</dd>
            </dl>
            {part.kind === "door" ? null : [["w", "plan.partWidth"], ["h", "plan.partDepth"]].map(([side, label]) => (
              <Field
                key={`${side}${part.id}`} label={t(label)} type="number" min="0.1" step="0.05" value={metres(part[side])}
                onCommit={(v) => apply(sizePart(plan, part.id, { [side]: units(Number(v)) }, areaOf))}
              />
            ))}
            {part.kind === "block" && (
              <label className="fp-field"><span>{t("plan.blockName")}</span>
                <input value={part.name ?? ""} maxLength={20} onChange={(e) => apply(updatePart(plan, part.id, { name: e.target.value }, areaOf))} />
              </label>
            )}
            {part.kind === "door" && <button type="button" className="fp-btn" onClick={() => apply(updatePart(plan, part.id, { rot: (part.rot + 1) % 4 }, areaOf))}>{t("plan.turn")}</button>}
          </>
        )}
        {picked.length > 1 && <h2>{t("plan.selected", { n: picked.length })}</h2>}
        {!area && !picked.length && (
          <>
            <h2>{where}</h2>
            {!demo && (
              <div className="fp-upload">
                <label className="fp-btn fp-btn--primary">{t("plan.upload")}<input type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={upload} /></label>
                {plan.floor.image && <button type="button" className="fp-btn" onClick={() => apply(resizeFloor(plan, { image: undefined }))}>{t("plan.dropImage")}</button>}
              </div>
            )}
            <Field key={`w${key}`} label={t("plan.width")} type="number" step="0.1" min="1.2" disabled={demo} value={metres(plan.floor.w)} onCommit={size((w) => ({ w }))} />
            <Field key={`h${key}`} label={t("plan.depth")} type="number" step="0.1" min="1.2" disabled={demo} value={metres(plan.floor.h)} onCommit={size((h) => ({ h }))} />
            <Field key={`g${key}`} label={t("plan.gridSize")} type="number" step="0.1" min="0.1" value={metres(plan.floor.grid)} onCommit={size((grid) => ({ grid }))} />
            <dl>
              <dt>{t("plan.gridCount")}</dt><dd>{t("plan.gridN", { cols, rows })}</dd>
              <dt>{t("plan.areas")}</dt><dd>{areas.map((a) => pick(a.name)).join("、")}</dd>
              <dt>{t("plan.isMarked")}</dt><dd>{t("plan.ofAreas", { n: marked, all: areas.length })}</dd>
              <dt>{t("plan.standing")}</dt><dd>{t("plan.ofRacks", { n: standing, all: total })}</dd>
            </dl>
            {demo && <p className="muted small">{t("plan.demoNote")}</p>}
          </>
        )}
      </aside>

      {drag && (
        <div className={`fp-ghost${drag.point ? "" : " is-off"}`} style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
          {carried?.point && <i style={{ width: CELL.w * zoom, height: CELL.h * zoom }} />}
          <span className={carried?.point ? "is-above" : undefined} style={carried?.point && { top: (-CELL.h / 2) * zoom - 6 }}>{KINDS.includes(drag.id) ? t(`plan.part.${drag.id}`) : rackName(drag.id)}</span>
        </div>
      )}
    </div>
  );
};

const FloorPlanEditor = (props) => <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;

export default FloorPlanEditor;
