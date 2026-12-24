// A flat country (or county) seen from above, in the same greys as the world map.
// Draws what it is given; navigation is RegionMap's, markers are markers/MarkerLayer's.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import {
  BufferGeometry, Float32BufferAttribute, LineBasicMaterial, MOUSE, Path, Plane, Raycaster, Shape, ShapeGeometry, TOUCH,
  Vector2, Vector3,
} from "three";
import SlimCanvas from "../components/hall3d/SlimCanvas";
import { fitRegions, labelPoint } from "./regionMath";

const WIDTH = 8.6;
const HEIGHT = 7;
const FOV = 40;
const LAND = "#d9dce2";
const LAND_ACTIVE = "#b9c4d8";
const MAX_LABELS = 30; // beyond this, names only show on hover
const GROUND = new Plane(new Vector3(0, 1, 0), 0);
const MOUSE_BUTTONS = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
const TOUCHES = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };

const toShape = (rings) => {
  const points = (r) => r.map(([x, y]) => new Vector2(x, y));
  const s = new Shape(points(rings[0]));
  s.holes = rings.slice(1).map((r) => new Path(points(r)));
  return s;
};

const outline = (polygons) => {
  const at = [];
  polygons.forEach((rings) => rings.forEach((r) => {
    for (let i = 1; i < r.length; i++) at.push(r[i - 1][0], r[i - 1][1], 0.002, r[i][0], r[i][1], 0.002);
  }));
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(at, 3));
};

const Block = ({ region, block, lineMaterial, active, showLabel, drillable, onHover, onOpen }) => (
  <group>
    <mesh
      geometry={block.fill}
      onPointerOver={(e) => { e.stopPropagation(); onHover(region.id); }}
      onPointerOut={() => onHover(null)}
      onClick={(e) => { e.stopPropagation(); if (e.delta <= 5 && drillable) onOpen(region.id); }}
    >
      <meshBasicMaterial color={active ? LAND_ACTIVE : LAND} toneMapped={false} />
    </mesh>
    <lineSegments geometry={block.lines} material={lineMaterial} />
    {(showLabel || active) && (
      <Html position={[block.label[0], block.label[1], 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <span className={`region-label${active ? " is-active" : ""}`}>{region.text}</span>
      </Html>
    )}
  </group>
);

const Scene = ({ regions, targetId, drillable, showNames, inset, onOpen, pickRef, markersRef }) => {
  const [hoverId, setHoverId] = useState(null);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useRef();

  const { blocks, toPlan, fromPlan } = useMemo(() => {
    const fit = fitRegions(regions, WIDTH, HEIGHT);
    return {
      toPlan: fit.toPlan,
      fromPlan: fit.fromPlan,
      blocks: fit.regions.map(({ feature, polygons }) => ({
        id: feature.id,
        label: labelPoint(polygons),
        fill: new ShapeGeometry(polygons.map(toShape)),
        lines: outline(polygons),
      })),
    };
  }, [regions]);
  useEffect(() => () => blocks.forEach((b) => { b.fill.dispose(); b.lines.dispose(); }), [blocks]);

  const lineMaterial = useMemo(() => new LineBasicMaterial({ color: "#f4f5f9", toneMapped: false }), []);
  useEffect(() => () => lineMaterial.dispose(), [lineMaterial]);

  // straight down, as close as the whole plan fits beside the inset
  useEffect(() => {
    const { width: w, height: h } = size;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, inset / 2, 0, w, h);
    const tan = Math.tan((FOV * Math.PI) / 360);
    const usable = Math.max(0.3, 1 - inset / w);
    const high = Math.max(HEIGHT / 2 / tan, WIDTH / 2 / tan / camera.aspect / usable) * 1.12;
    camera.position.set(0, high, 0.001); // not exactly above: OrbitControls needs a direction for "up"
    controls.current.target.set(0, 0, 0);
    controls.current.update();
    setHoverId(null);
    invalidate();
  }, [blocks, size, inset, camera, invalidate]);

  const project = useCallback((site) => {
    const [x, y] = toPlan(site.lng, site.lat);
    const v = new Vector3(x, 0, -y).project(camera);
    return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height, visible: true };
  }, [toPlan, camera, size]);
  useFrame(() => { camera.updateMatrixWorld(); markersRef.current?.update(project); });

  useEffect(() => {
    if (!pickRef) return undefined;
    const raycaster = new Raycaster();
    const hit = new Vector3();
    pickRef.current = (x, y) => {
      const r = gl.domElement.getBoundingClientRect();
      const ndc = new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
      if (!(Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1)) return null;
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray.intersectPlane(GROUND, hit) ? fromPlan(hit.x, -hit.z) : null;
    };
    return () => { pickRef.current = null; };
  }, [pickRef, gl, camera, fromPlan]);

  useEffect(() => { gl.domElement.style.cursor = hoverId && drillable ? "pointer" : ""; }, [gl, hoverId, drillable]);

  const byId = new Map(regions.map((r) => [r.id, r]));
  return (
    <>
      <group rotation-x={-Math.PI / 2}>
        {blocks.map((b) => byId.has(b.id) && (
          <Block
            key={b.id} region={byId.get(b.id)} block={b} lineMaterial={lineMaterial}
            active={b.id === (targetId ?? hoverId)} showLabel={showNames && blocks.length <= MAX_LABELS} drillable={drillable}
            onHover={setHoverId} onOpen={onOpen}
          />
        ))}
      </group>
      <OrbitControls
        ref={controls} makeDefault enableRotate={false} screenSpacePanning mouseButtons={MOUSE_BUTTONS} touches={TOUCHES}
        minDistance={0.8} maxDistance={24}
      />
    </>
  );
};

const RegionScene = ({ fallback, ...props }) => (
  <SlimCanvas fallback={fallback} dpr={[1, 2]} frameloop="demand" camera={{ position: [0, 11, 0.001], fov: FOV }} gl={{ antialias: true }}>
    <Scene {...props} />
  </SlimCanvas>
);

export default RegionScene;
