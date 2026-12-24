// Network topology settings: check what the probe found, add what it can't see, and tidy the map.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyNodeChanges, ConnectionMode, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useLang } from "../i18n";
import { useDragToMap } from "../placement/useDragToMap";
import { DEVICES, SUBNETS } from "./topoData";
import {
  acceptPorts, addBlock, arrange, blockOf, connect, deviceOf, GRID, linksOf, moveItems, NODE, placeDevice, removeBlock, removeDevice, removeLink, todoOf, updateBlock, updateLink,
} from "./topoMath";
import { edgeTypes, nodeTypes, sidesFor } from "./topoNodes";

const NEW_BLOCK = "+block";
const SOURCES = ["whatsup", "snmp"];
const PERIODS = ["hourly", "daily", "weekly"];

const Editor = ({ store }) => {
  const { t, lang } = useLang();
  const { topo, setTopo, list } = store;
  const flow = useReactFlow();
  const boxRef = useRef(null);
  const [pickedIds, setPicked] = useState([]); // devices, one frame or one line
  const [notice, setNotice] = useState(null);
  const [probed, setProbed] = useState(null); // when the pretend probe last ran
  const [probing, setProbing] = useState(false);
  const [target, setTarget] = useState("");
  const [rev, setRev] = useState(0);

  const links = useMemo(() => linksOf(topo), [topo]);
  const todo = useMemo(() => todoOf(topo), [topo]);
  const picked = useMemo(
    () => pickedIds.filter((id) => topo.at[id] || topo.blocks.some((b) => b.id === id) || links.some((l) => l.id === id)),
    [pickedIds, topo, links],
  );
  const edit = (next, text) => { setTopo(next); setNotice(text ? { text } : null); };
  const newId = (prefix) => `${prefix}${Date.now().toString(36)}`;

  /* —— drawing —— */
  const latest = useRef();
  latest.current = { topo, edit };
  const built = useMemo(() => {
    const linked = new Set(links.flatMap((l) => [l.a, l.b]));
    return [
      ...topo.blocks.map((b) => ({
        id: b.id, type: "frame", position: { x: b.x, y: b.y }, width: b.w, height: b.h, zIndex: -1, dragHandle: ".tp-block__name",
        data: { name: b.name, onResize: (r) => latest.current.edit(updateBlock(latest.current.topo, b.id, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v / GRID) * GRID])))) },
      })),
      ...Object.entries(topo.at).map(([id, p]) => {
        const b = blockOf(topo, id); // a frame's devices are its children, so they travel with it
        return {
          id, type: "device", parentId: b?.id, position: { x: p.x - (b?.x ?? 0), y: p.y - (b?.y ?? 0) }, zIndex: 2,
          ariaLabel: `${id} ${t(`topo.status.${deviceOf(id).status}`)}`, data: { device: deviceOf(id), loose: !linked.has(id) },
        };
      }),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topo, links, t, rev]);
  const [nodes, setNodes] = useState(built);
  useEffect(() => setNodes((old) => {
    const sizes = new Map(old.map((n) => [n.id, n.measured])); // see ADR 0005: unmeasured nodes break the selection box
    return built.map((n) => ({ ...n, measured: sizes.get(n.id) && n.width ? { width: n.width, height: n.height } : sizes.get(n.id), selected: picked.includes(n.id) }));
  }), [built, picked]);
  const edges = useMemo(() => links.map((l) => {
    const [sourceHandle, targetHandle] = sidesFor(topo.at[l.a], topo.at[l.b]);
    return { id: l.id, type: "link", source: l.a, target: l.b, sourceHandle, targetHandle, selected: picked.includes(l.id), focusable: false, data: { ...l, empty: t("topo.noPorts"), onPick: () => setPicked([l.id]) } };
  }), [links, topo.at, picked, t]);

  const onNodesChange = (changes) => {
    setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== "remove" && c.type !== "select"), ns));
    const selects = changes.filter((c) => c.type === "select" && topo.at[c.id]); // frames are picked by their name only
    if (selects.length) {
      setPicked((ids) => {
        const next = new Set(ids.filter((id) => topo.at[id]));
        selects.forEach((c) => (c.selected ? next.add(c.id) : next.delete(c.id)));
        return next.size === ids.length && ids.every((id) => next.has(id)) ? ids : [...next];
      });
    }
    const moves = Object.fromEntries(changes.filter((c) => c.type === "position" && c.dragging === false && c.position && !c.resizing).map((c) => {
      const b = topo.at[c.id] && blockOf(topo, c.id);
      return [c.id, { x: c.position.x + (b?.x ?? 0), y: c.position.y + (b?.y ?? 0) }];
    }));
    const from = (id) => topo.at[id] ?? topo.blocks.find((b) => b.id === id);
    if (Object.entries(moves).some(([id, p]) => from(id).x !== p.x || from(id).y !== p.y)) edit(moveItems(topo, moves));
  };
  const link = (a, b) => {
    const id = newId("m");
    const result = connect(topo, id, a, b);
    if (result.error) { setNotice({ bad: true, text: t(result.error) }); return; }
    edit(result.topo, t("topo.linkMade"));
    setPicked([id]);
    setTarget("");
  };

  /* —— dragging in from the left —— */
  const at = useCallback((x, y) => {
    const r = boxRef.current.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? flow.screenToFlowPosition({ x, y }, { snapToGrid: false }) : null;
  }, [flow]);
  const drop = (id, point) => {
    if (!point) { setNotice({ text: t("topo.missed") }); return; }
    if (id === NEW_BLOCK) {
      const block = newId("b");
      edit(addBlock(topo, block, t("topo.blockName", { n: topo.blocks.length + 1 }), point));
      setPicked([block]);
    } else {
      edit(placeDevice(topo, id, point), t("topo.placed", { name: id }));
      setPicked([id]);
    }
  };
  const { drag, grab } = useDragToMap({ pick: at, onDrop: drop });
  const dragged = useRef(false);
  if (drag) dragged.current = true;
  const press = (e, id) => { dragged.current = false; grab(e.nativeEvent, id); };
  const click = (fn) => () => { if (!dragged.current) fn(); };
  const addDevice = (id) => { edit(placeDevice(topo, id), t("topo.placed", { name: id })); setPicked([id]); setFitting((n) => n + 1); };
  const middleOfView = () => { const r = boxRef.current.getBoundingClientRect(); return at(r.left + r.width / 2, r.top + r.height / 2); };

  const [fitting, setFitting] = useState(0);
  const fit = useCallback(() => {
    const boxes = [...Object.values(latest.current.topo.at).map((p) => ({ ...p, ...NODE })), ...latest.current.topo.blocks];
    if (!boxes.length) return;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    flow.fitBounds({ x, y, width: Math.max(...boxes.map((b) => b.x + b.w)) - x, height: Math.max(...boxes.map((b) => b.y + b.h)) - y }, { padding: 0.08 });
  }, [flow]);
  useEffect(() => { const id = requestAnimationFrame(fit); return () => cancelAnimationFrame(id); }, [fit, fitting]);

  const probe = () => {
    setProbing(true);
    setTimeout(() => { setProbing(false); setProbed(new Date()); setNotice({ text: t("topo.probeDemo") }); }, 900);
  };

  /* —— the selected item —— */
  const one = picked.length === 1 ? picked[0] : null;
  const device = one && topo.at[one] && deviceOf(one);
  const line = one && links.find((l) => l.id === one);
  const block = one && topo.blocks.find((b) => b.id === one);
  const free = device ? DEVICES.filter((d) => topo.at[d.id] && d.id !== one && !links.some((l) => (l.a === one && l.b === d.id) || (l.b === one && l.a === d.id))) : [];
  const remove = () => {
    if (!picked.length || (line && !line.manual)) return;
    if (line) edit(removeLink(topo, one));
    else if (block) edit(removeBlock(topo, one));
    else edit(picked.reduce(removeDevice, topo), t("topo.backInList", { n: picked.length }));
    setPicked([]);
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.("input, select, textarea")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && picked.length) { e.preventDefault(); remove(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fp tp">
      <aside className="fp-side">
        <h3 className="tp-first">{t("topo.todo", { n: todo.length })}</h3>
        {!todo.length && <p className="muted small">{t("topo.todoDone")}</p>}
        <ul className="tp-todo">
          {todo.map((i) => (i.kind === "device" ? (
            <li key={i.id} className={i.near ? "is-found" : undefined} onPointerDown={(e) => { if (!e.target.closest(".fp-btn")) press(e, i.id); }}>
              <button type="button" className="tp-todo__name" title={t("topo.dragHint")} onClick={click(() => addDevice(i.id))}>
                <b>{i.id}</b><span className="muted small">{t("topo.mainIp")}・{i.device.ip}</span>
              </button>
              {i.near && <span className="muted small">{t("topo.seenOn", { name: i.near })}</span>}
              {i.near && <button type="button" className="fp-btn fp-btn--add" onClick={() => addDevice(i.id)}>{t("topo.addToMap")}</button>}
            </li>
          ) : (
            <li key={i.id} className="is-found is-ports">
              <button type="button" className="tp-todo__name" onClick={() => setPicked([i.id])}><b>{i.link.a} {i.link.found.portA}</b>
                <span className="muted small">{t("topo.portsDiffer", { was: i.link.portA, now: i.link.found.portA, name: i.link.b })}</span>
              </button>
              <button type="button" className="fp-btn fp-btn--add" onClick={() => edit(acceptPorts(topo, i.id), t("topo.portsTaken"))}>{t("topo.accept")}</button>
            </li>
          )))}
        </ul>
        <h3>{t("topo.blocks")}</h3>
        <div className="fp-parts">
          <button type="button" title={t("plan.partHint")} onPointerDown={(e) => press(e, NEW_BLOCK)} onClick={click(() => drop(NEW_BLOCK, middleOfView()))}><i className="fp-swatch fp-swatch--zone" />＋ {t("topo.block")}</button>
        </div>
      </aside>

      <section className="fp-main">
        <div className="fp-tools">
          <span className="muted">{t("topo.source")}</span>
          <div className="fp-floors" role="group" aria-label={t("topo.source")}>
            {SOURCES.map((s) => <button key={s} type="button" aria-pressed={s === topo.source} onClick={() => edit({ ...topo, source: s })}>{t(`topo.source.${s}`)}</button>)}
          </div>
          <label><span className="muted">{t("topo.period")}</span>
            <select value={topo.period} onChange={(e) => edit({ ...topo, period: e.target.value })}>{PERIODS.map((p) => <option key={p} value={p}>{t(`topo.period.${p}`)}</option>)}</select>
          </label>
          <button type="button" className="fp-btn" disabled={probing} onClick={probe}>{t(probing ? "topo.probing" : "topo.probe")}</button>
          <button type="button" className="fp-btn" onClick={() => { edit(arrange(topo), t("topo.arranged")); setRev((n) => n + 1); setFitting((n) => n + 1); }}>{t("topo.arrange")}</button>
          <span className="spacer" />
          <button type="button" className="fp-btn" aria-label={t("plan.zoomOut")} onClick={() => flow.zoomOut()}>−</button>
          <button type="button" className="fp-btn" aria-label={t("plan.zoomIn")} onClick={() => flow.zoomIn()}>＋</button>
          <button type="button" className="fp-btn" onClick={fit}>{t("plan.fit")}</button>
        </div>
        <p className="tp-range muted small">
          <span title={SUBNETS.join("\n")}>{t("topo.range", { n: SUBNETS.length })}</span>
          <span>{probed ? t("topo.lastProbe", { at: probed.toLocaleString(lang === "zh" ? "zh-TW" : "en", { dateStyle: "short", timeStyle: "short" }) }) : t("topo.neverProbed")}</span>
        </p>
        <p className={`fp-hint${notice?.bad ? " is-bad" : ""}`} role="status">{notice?.text ?? t("topo.hint")}</p>
        <div ref={boxRef} className={`fp-canvas tp-canvas${drag ? " is-dropping" : ""}`}>
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
            onConnect={(c) => link(c.source, c.target)} connectionMode={ConnectionMode.Loose} connectionRadius={30}
            onNodeClick={(e, n) => { if (!e.shiftKey && !e.metaKey && !e.ctrlKey) setPicked([n.id]); }}
            onEdgeClick={(_, l) => setPicked([l.id])} onPaneClick={() => { setPicked([]); setNotice(null); }}
            snapToGrid snapGrid={[GRID, GRID]} minZoom={0.2} maxZoom={2.5}
            selectionOnDrag selectionMode={SelectionMode.Partial} panOnDrag={[1, 2]} multiSelectionKeyCode={["Meta", "Control", "Shift"]} selectionKeyCode={null}
            deleteKeyCode={null} elevateNodesOnSelect={false}
          />
        </div>
        <div className="fp-legend">
          {["auto", "manual", "mismatch", "down"].map((s) => <span key={s}><i className={`tp-key tp-key--${s}`} />{t(`topo.legend.${s}`)}</span>)}
        </div>
      </section>

      <aside className="fp-props">
        <h2>{t("topo.changes", { n: list.length })}</h2>
        {list.length ? <ul className="tp-changes">{list.map((c, i) => <li key={i}>{t(`topo.change.${c.key}`, c.vars)}</li>)}</ul> : <p className="muted">{t("topo.none")}</p>}
        {device && (
          <section className="tp-one">
            <h2>{device.name}</h2>
            <dl>
              <dt>{t("topo.kind")}</dt><dd>{t(`topo.type.${device.type}`)}</dd>
              <dt>{t("topo.mainIp")}</dt><dd>{device.ip}</dd>
              <dt>{t("col.status")}</dt><dd>{t(`topo.status.${device.status}`)}</dd>
              <dt>{t("topo.block")}</dt><dd>{blockOf(topo, one)?.name ?? t("topo.none")}</dd>
            </dl>
            <label className="fp-field"><span>{t("topo.linkTo")}</span>
              <select value={free.some((d) => d.id === target) ? target : ""} onChange={(e) => setTarget(e.target.value)}>
                <option value="">{t("topo.choose")}</option>{free.map((d) => <option key={d.id}>{d.id}</option>)}
              </select>
            </label>
            <div className="fp-upload">
              <button type="button" className="fp-btn" disabled={!free.some((d) => d.id === target)} onClick={() => link(one, target)}>{t("topo.addLink")}</button>
              <button type="button" className="fp-btn" onClick={remove}>{t("plan.takeOff")}</button>
            </div>
          </section>
        )}
        {line && (
          <section className="tp-one">
            <h2>{line.a} ↔ {line.b}</h2>
            {line.manual ? [["portA", line.a], ["portB", line.b]].map(([key, name]) => (
              <label key={key} className="fp-field"><span>{t("topo.portOf", { name })}</span>
                <input value={line[key]} maxLength={20} placeholder="Gi0/1" onChange={(e) => edit(updateLink(topo, line.id, { [key]: e.target.value }))} />
              </label>
            )) : (
              <dl><dt>{line.a}</dt><dd>{line.portA}</dd><dt>{line.b}</dt><dd>{line.portB}</dd></dl>
            )}
            <p className="muted small">{t(line.manual ? "topo.manualNote" : "topo.autoNote")}</p>
            {line.manual && <button type="button" className="fp-btn" onClick={remove}>{t("topo.removeLink")}</button>}
          </section>
        )}
        {block && (
          <section className="tp-one">
            <label className="fp-field"><span>{t("plan.blockName")}</span><input value={block.name} maxLength={20} onChange={(e) => edit(updateBlock(topo, one, { name: e.target.value }))} /></label>
            <p className="muted small">{t("topo.blockNote", { n: Object.keys(topo.at).filter((id) => blockOf(topo, id)?.id === one).length })}</p>
            <button type="button" className="fp-btn" onClick={remove}>{t("topo.removeBlock")}</button>
          </section>
        )}
        {picked.length > 1 && <section className="tp-one"><h2>{t("plan.selected", { n: picked.length })}</h2><button type="button" className="fp-btn" onClick={remove}>{t("plan.takeOff")}</button></section>}
      </aside>

      {drag && (
        <div className={`fp-ghost${drag.point ? "" : " is-off"}`} style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}><span>{drag.id === NEW_BLOCK ? t("topo.block") : drag.id}</span></div>
      )}
    </div>
  );
};

const TopologyEditor = (props) => <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;

export default TopologyEditor;
