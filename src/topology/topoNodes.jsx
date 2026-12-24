// Nodes and lines of the topology map. They only draw.
import { BaseEdge, EdgeLabelRenderer, getStraightPath, Handle, NodeResizer, Position } from "@xyflow/react";
import { useLang } from "../i18n";
import { NODE } from "./topoMath";

const SIDES = [["top", Position.Top], ["right", Position.Right], ["bottom", Position.Bottom], ["left", Position.Left]];

const DeviceNode = ({ data, selected }) => {
  const { t } = useLang();
  const { device: d, loose } = data;
  return (
    <div className={`tp-device${d.status === "down" ? " is-down" : loose ? " is-loose" : ""}${selected ? " is-selected" : ""}`} style={{ width: NODE.w, height: NODE.h }}>
      <b><i />{d.name}</b>
      <span>{t(`topo.type.${d.type}`)}・{d.ip}</span>
      {SIDES.map(([id, position]) => <Handle key={id} id={id} type="source" position={position} title={t("topo.handle")} />)}
    </div>
  );
};

const BlockNode = ({ data, selected }) => (
  <div className={`tp-block${selected ? " is-selected" : ""}`}>
    <NodeResizer isVisible={selected} minWidth={NODE.w + 20} minHeight={NODE.h + 40} onResizeEnd={(_, r) => data.onResize({ x: r.x, y: r.y, w: r.width, h: r.height })} />
    <span className="tp-block__name">{data.name}</span>
  </div>
);

const LinkEdge = ({ id, sourceX, sourceY, targetX, targetY, data, selected }) => {
  const [path, x, y] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const label = data.portA || data.portB ? `${data.portA || "?"} ↔ ${data.portB || "?"}` : data.empty;
  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={16} className={`tp-line tp-line--${data.state}${selected ? " is-selected" : ""}`} />
      <EdgeLabelRenderer>
        <button
          type="button" className={`tp-port tp-port--${data.state}${selected ? " is-selected" : ""} nodrag nopan`} onClick={data.onPick}
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
        >{label}</button>
      </EdgeLabelRenderer>
    </>
  );
};

export const nodeTypes = { device: DeviceNode, frame: BlockNode };
export const edgeTypes = { link: LinkEdge };

/** Which side of each box a line leaves from: sideways for neighbours on one level, else top and bottom. */
export const sidesFor = (a, b) => {
  if (Math.abs(a.y - b.y) < NODE.h) return a.x < b.x ? ["right", "left"] : ["left", "right"];
  return a.y < b.y ? ["bottom", "top"] : ["top", "bottom"];
};
