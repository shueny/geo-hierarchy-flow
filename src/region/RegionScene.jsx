// Extruded administrative regions with a pin per site. Draws what it is given; navigation is RegionMap's.
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { CylinderGeometry, ExtrudeGeometry, Path, Plane, Raycaster, Shape, SphereGeometry, Vector2, Vector3 } from "three";
import SlimCanvas from "../components/hall3d/SlimCanvas";
import { STATUS_COLOR } from "../components/colors";
import { fitRegions, labelPoint } from "./regionMath";

const WIDTH = 8.6;
const HEIGHT = 7;
const THICK = 0.22;
const COLOURS = ["#f2b8a0", "#f7d774", "#b9d98c", "#9cc7ea", "#c9b8e8", "#8fd3c4"];
const MAX_LABELS = 30; // beyond this, names only show on hover

const toShape = (rings) => {
  const points = (r) => r.map(([x, y]) => new Vector2(x, y));
  const s = new Shape(points(rings[0]));
  s.holes = rings.slice(1).map((r) => new Path(points(r)));
  return s;
};

const Block = ({ region, geometry, label, active, showLabel, drillable, onHover, onOpen }) => (
  <group>
    <mesh
      geometry={geometry}
      scale-z={active ? 1.8 : 1}
      onPointerOver={(e) => { e.stopPropagation(); onHover(region.id); }}
      onPointerOut={() => onHover(null)}
      onClick={(e) => { e.stopPropagation(); if (e.delta <= 5 && drillable) onOpen(region.id); }}
    >
      <meshStandardMaterial color={COLOURS[region.colour]} roughness={0.9} />
    </mesh>
    {(showLabel || active) && (
      <Html position={[label[0], label[1], THICK * (active ? 1.8 : 1)]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <span className={`region-label${active ? " is-active" : ""}`}>{region.text}</span>
      </Html>
    )}
  </group>
);

const Pin = ({ site, at, geo, selected, onSelect, onGrab }) => {
  const size = selected ? 1.5 : 1;
  return (
    <group position={[at[0], at[1], THICK]} scale={size}>
      <mesh geometry={geo.stem} position-z={0.3} rotation-x={Math.PI / 2}><meshBasicMaterial color="#475467" /></mesh>
      <mesh
        geometry={geo.head}
        position-z={0.62}
        onPointerOver={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); if (e.delta <= 5) onSelect(site.id); }}
      >
        <meshBasicMaterial color={STATUS_COLOR[site.status]} />
      </mesh>
      <Html position={[0, 0, 0.95]} center zIndexRange={[20, 10]}>
        <button
          type="button" className={`region-pin${selected ? " is-selected" : ""}${onGrab ? " is-movable" : ""}`} onClick={() => onSelect(site.id)}
          // the label sits inside the canvas wrapper: without this the camera would orbit too
          onPointerDown={(e) => { if (onGrab) { e.stopPropagation(); onGrab(e.nativeEvent, site.id, at); } }}
        >{site.text}</button>
      </Html>
    </group>
  );
};

const TOP = new Plane(new Vector3(0, 1, 0), -THICK); // the blocks' upper face, where pins stand

const Scene = ({ regions, sites, selectedId, targetId, drillable, onOpen, onSelect, onGrab, pickRef }) => {
  const [hoverId, setHoverId] = useState(null);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const controls = useRef();

  const { blocks, toPlan, fromPlan } = useMemo(() => {
    const fit = fitRegions(regions, WIDTH, HEIGHT);
    return {
      toPlan: fit.toPlan,
      fromPlan: fit.fromPlan,
      blocks: fit.regions.map(({ feature, polygons }) => ({
        id: feature.id,
        label: labelPoint(polygons),
        geometry: new ExtrudeGeometry(polygons.map(toShape), { depth: THICK, bevelEnabled: false }),
      })),
    };
  }, [regions]);
  useEffect(() => () => blocks.forEach((b) => b.geometry.dispose()), [blocks]);

  useEffect(() => {
    if (!pickRef) return undefined;
    const raycaster = new Raycaster();
    const hit = new Vector3();
    pickRef.current = (x, y) => {
      const r = gl.domElement.getBoundingClientRect();
      const ndc = new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
      if (!(Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1)) return null;
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray.intersectPlane(TOP, hit) ? fromPlan(hit.x, -hit.z) : null;
    };
    return () => { pickRef.current = null; };
  }, [pickRef, gl, camera, fromPlan]);

  // The label is grabbed well above the ground, so hand over where the pin's foot is on screen:
  // dropping by pointer position would make every small move jump north.
  const grabPin = onGrab && ((e, id, [x, y]) => {
    const r = gl.domElement.getBoundingClientRect();
    const v = new Vector3(x, THICK, -y).project(camera);
    onGrab(e, id, { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height });
  });

  const pinGeo = useMemo(() => ({ stem: new CylinderGeometry(0.025, 0.025, 0.6, 8), head: new SphereGeometry(0.13, 20, 14) }), []);
  useEffect(() => () => { pinGeo.stem.dispose(); pinGeo.head.dispose(); }, [pinGeo]);

  useEffect(() => { setHoverId(null); controls.current?.reset(); }, [blocks]);
  useEffect(() => { gl.domElement.style.cursor = hoverId && drillable ? "pointer" : ""; }, [gl, hoverId, drillable]);

  const byId = new Map(regions.map((r) => [r.id, r]));
  return (
    <>
      <hemisphereLight args={["#ffffff", "#c8d0dc", 2.2]} />
      <directionalLight position={[-4, 9, 5]} intensity={1.6} />
      <group rotation-x={-Math.PI / 2}>
        {blocks.map((b) => byId.has(b.id) && (
          <Block
            key={b.id} region={byId.get(b.id)} geometry={b.geometry} label={b.label}
            active={b.id === (targetId ?? hoverId)} showLabel={blocks.length <= MAX_LABELS} drillable={drillable}
            onHover={setHoverId} onOpen={onOpen}
          />
        ))}
        {sites.map((s) => (
          <Pin key={s.id} site={s} at={toPlan(s.lng, s.lat)} geo={pinGeo} selected={s.id === selectedId} onSelect={onSelect} onGrab={grabPin} />
        ))}
      </group>
      <OrbitControls ref={controls} makeDefault maxPolarAngle={Math.PI / 2.3} minDistance={3} maxDistance={18} />
    </>
  );
};

const RegionScene = ({ fallback, ...props }) => (
  <SlimCanvas fallback={fallback} dpr={[1, 2]} frameloop="demand" camera={{ position: [0, 9, 5], fov: 42 }} gl={{ antialias: true }}>
    <Scene {...props} />
  </SlimCanvas>
);

export default RegionScene;
