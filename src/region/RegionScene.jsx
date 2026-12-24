// Extruded administrative regions with a pin per site. Draws what it is given; navigation is RegionMap's.
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { CylinderGeometry, ExtrudeGeometry, Path, Shape, SphereGeometry, Vector2 } from "three";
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

const Pin = ({ site, at, geo, selected, onSelect }) => {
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
        <button type="button" className={`region-pin${selected ? " is-selected" : ""}`} onClick={() => onSelect(site.id)}>{site.text}</button>
      </Html>
    </group>
  );
};

const Scene = ({ regions, sites, selectedId, drillable, onOpen, onSelect }) => {
  const [hoverId, setHoverId] = useState(null);
  const gl = useThree((s) => s.gl);
  const controls = useRef();

  const { blocks, toPlan } = useMemo(() => {
    const fit = fitRegions(regions, WIDTH, HEIGHT);
    return {
      toPlan: fit.toPlan,
      blocks: fit.regions.map(({ feature, polygons }) => ({
        id: feature.id,
        label: labelPoint(polygons),
        geometry: new ExtrudeGeometry(polygons.map(toShape), { depth: THICK, bevelEnabled: false }),
      })),
    };
  }, [regions]);
  useEffect(() => () => blocks.forEach((b) => b.geometry.dispose()), [blocks]);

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
            active={b.id === hoverId} showLabel={blocks.length <= MAX_LABELS} drillable={drillable}
            onHover={setHoverId} onOpen={onOpen}
          />
        ))}
        {sites.map((s) => (
          <Pin key={s.id} site={s} at={toPlan(s.lng, s.lat)} geo={pinGeo} selected={s.id === selectedId} onSelect={onSelect} />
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
