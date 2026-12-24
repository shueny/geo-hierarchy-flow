// What React Flow draws on the floor plan. Nodes only draw; every rule is in planMath.js.
import { NodeResizer } from "@xyflow/react";
import { useLang } from "../i18n";
import { BASE, BASE_COLUMNS, CELL, gridCount, M } from "./planMath";

const PAD = 70; // room for axis bubbles and dimensions
export const frameOf = (floor) => ({ x: -PAD, y: -PAD, w: floor.w + PAD * 2, h: floor.h + PAD * 2 });

const Door = ({ x, y, size = 1.2 * M, turn = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}>
    <path d={`M0 0 H${size}`} stroke="#fff" strokeWidth="6" />
    <path d={`M0 0 V${size} A${size} ${size} 0 0 0 ${size} 0`} fill="#fff" stroke="#8a93a3" />
  </g>
);

// Numbers on both sides: letters would read like the groups' own "A1".
const PlainRoom = ({ floor, grid }) => {
  const { w, h, grid: g, image } = floor;
  const { cols, rows } = gridCount(floor);
  const upTo = (n) => Array.from({ length: n }, (_, i) => i);
  const mid = (i, length) => (i * g + Math.min(length, (i + 1) * g)) / 2; // of a cell, the last one may be cut
  const every = Math.max(1, Math.ceil(16 / g)); // don't let labels run into each other
  return (
    <>
      <rect x="0" y="0" width={w} height={h} fill="#fff" />
      {image && <image href={image} x="0" y="0" width={w} height={h} preserveAspectRatio="none" />}
      {grid && upTo(cols).map((i) => <path key={`x${i}`} d={`M${i * g} 0 V${h}`} className="fp-gridline" />)}
      {grid && upTo(rows).map((i) => <path key={`y${i}`} d={`M0 ${i * g} H${w}`} className="fp-gridline" />)}
      <rect x="0" y="0" width={w} height={h} className="fp-plain" />
      {upTo(cols).filter((i) => i % every === 0).map((i) => <text key={`c${i}`} x={mid(i, w)} y="-10" className="fp-mark">{i + 1}</text>)}
      {upTo(rows).filter((i) => i % every === 0).map((i) => <text key={`r${i}`} x="-16" y={mid(i, h) + 4} className="fp-mark">{i + 1}</text>)}
    </>
  );
};

const BaseNode = ({ data }) => {
  const { t } = useLang();
  const { w, h } = data.floor;
  const frame = frameOf(data.floor);
  if (data.floor.base !== "demo") {
    return (
      <svg className="fp-base" width={frame.w} height={frame.h} viewBox={`${-PAD} ${-PAD} ${frame.w} ${frame.h}`} aria-hidden="true">
        <PlainRoom {...data} />
      </svg>
    );
  }
  return (
    <svg className="fp-base" width={frame.w} height={frame.h} viewBox={`${-PAD} ${-PAD} ${frame.w} ${frame.h}`} aria-hidden="true">
      {BASE.axesX.map((x, i) => (
        <g key={x}><path d={`M${x} -30 V${h}`} className="fp-axis" /><circle cx={x} cy="-44" r="13" className="fp-bubble" /><text x={x} y="-39">{i + 1}</text></g>
      ))}
      {BASE.axesY.map((y, i) => (
        <g key={y}><path d={`M-30 ${y} H${w}`} className="fp-axis" /><text x="-46" y={y + 5}>{"ABC"[i]}</text></g>
      ))}
      {BASE.rooms.map((r) => (
        <g key={r.id}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} className={`fp-room fp-room--${r.id}`} />
          <text x={r.x + r.w / 2} y={r.y + r.h / 2} className="fp-room__name">{t(`plan.room.${r.id}`)}</text>
          <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 22} className="fp-room__sub">{t(`plan.roomSub.${r.id}`)}</text>
        </g>
      ))}
      <rect x="0" y="0" width={w} height={h} className="fp-wall" />
      <Door x={26.4 * M} y={2.4 * M} turn={90} />
      <Door x={26.4 * M} y={7.8 * M} turn={90} />
      <Door x={30 * M} y={15.6 * M} turn={180} />
      <Door x={3.6 * M} y={18 * M} turn={180} />
      <Door x={14.4 * M} y={h} size={1.8 * M} turn={180} />
      <text x={14 * M} y={19.4 * M} className="fp-room__sub">{t("plan.entrance")}</text>
      <text x={21.6 * M} y={14.3 * M} className="fp-room__sub">{t("plan.corridor")}</text>
      {BASE.cracs.map((c) => (
        <g key={`${c.x}-${c.y}`}><rect x={c.x} y={c.y} width={c.w} height={c.h} className="fp-crac" /><text x={c.x + c.w / 2} y={c.y + c.h / 2 + 5} className="fp-room__sub">CRAC</text></g>
      ))}
      {BASE_COLUMNS.map((c) => <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={c.w} height={c.h} className="fp-column" />)}
      <path d={`M0 ${h + 40} H${w} M0 ${h + 30} V${h + 50} M${w} ${h + 30} V${h + 50}`} className="fp-dim" />
      <text x={w / 2} y={h + 34}>{w / M} m</text>
      <path d={`M${w + 40} 0 V${h} M${w + 30} 0 H${w + 50} M${w + 30} ${h} H${w + 50}`} className="fp-dim" />
      <text x={w + 52} y={h / 2} transform={`rotate(90 ${w + 52} ${h / 2})`}>{h / M} m</text>
    </svg>
  );
};

const ZoneNode = ({ data }) => (
  <div className={`fp-zone${data.active ? " is-active" : ""}${data.error ? " is-error" : ""}`} style={{ width: data.w, height: data.h }}>
    {data.label && <button type="button" className="fp-zone__label nodrag" onClick={data.onPick}>{data.label}</button>}
  </div>
);

const RackNode = ({ data, selected }) => (
  <div className={`fp-rack fp-rack--${["down", "left", "up", "right"][data.rot]}${selected ? " is-selected" : ""}`} style={{ width: data.w, height: data.h }}>
    {data.number && <b>{data.number}</b>}
    <span>{data.label}</span>
  </div>
);

// Cells show their number; a rack standing on one covers it and shows the same number itself.
const GroupNode = ({ data }) => (
  <div className={`fp-group${data.active ? " is-active" : ""}`} style={{ gridTemplateColumns: `repeat(${data.cols}, ${CELL.w}px)`, gridAutoRows: CELL.h }}>
    <span className="fp-group__name">{data.name}</span>
    {Array.from({ length: data.cols * data.rows }, (_, i) => <i key={i}>{data.name}{i + 1}</i>)}
  </div>
);

const PartNode = ({ data, selected }) => {
  const { kind, w, h, rot, label, onResize } = data;
  const resizable = kind === "cold" || kind === "hot" || kind === "block";
  return (
    <div className={`fp-part fp-part--${kind}${selected ? " is-selected" : ""}`} style={resizable ? undefined : { width: w, height: h }}>
      {resizable && (
        <NodeResizer isVisible={selected} minWidth={CELL.w} minHeight={CELL.w} onResizeEnd={(_, r) => onResize({ x: r.x, y: r.y, w: r.width, h: r.height })} />
      )}
      {kind === "door"
        ? <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}><g transform={`rotate(${rot * 90} ${w / 2} ${h / 2})`}><path d={`M0 2 V${h} A${h} ${w} 0 0 0 ${w} 2 Z`} fill="#fff" stroke="#8a93a3" strokeWidth="2" /><path d={`M0 2 H${w}`} stroke="#2b3648" strokeWidth="4" /></g></svg>
        : <span>{label}</span>}
    </div>
  );
};

// not "group": React Flow styles that name itself (padding, border, 150 px wide)
export const nodeTypes = { base: BaseNode, zone: ZoneNode, rack: RackNode, rackGroup: GroupNode, part: PartNode };
