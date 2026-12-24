// WebGL globe that unfolds into a flat map.
//
// One 256×128 grid mesh; each vertex's uv is its (lon, lat). The vertex shader
// mixes the sphere position s(lon, lat) with the plane position p = (lon, Mercator(lat), 1)
// by uMorph — 0 is the globe, 1 is the flat map — so the switch is one continuous
// animation instead of swapping two maps. Land and borders come from the bundled Natural Earth
// file, drawn into an equirectangular canvas used as the texture. Sites are DOM rings on top
// (markers/MarkerLayer), told on every frame where they are.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three-stdlib";
import { feature, mesh } from "topojson-client";
import { LAT_MAX, LAT_MIN, LON0, flatY, surfacePoint, rayToLngLat, easeInOutCubic } from "./globeMath";
import { hasWebGL } from "./webgl";
import { loadMap, statesObject } from "../region/regionData";
import { polygonsOf } from "../region/regionMath";
import MarkerLayer from "../markers/MarkerLayer";

const FOV = 40;
const GLOBE_DIST = 3.4;
const FLAT_W = Math.PI * 2;
const FLAT_H = flatY(LAT_MAX) - flatY(LAT_MIN);
const FLAT_Y = (flatY(LAT_MAX) + flatY(LAT_MIN)) / 2;
// the globe starts on the Asia-Pacific sites, wherever the flat map is centred
const GLOBE_HOME = surfacePoint(12, 121, 0).pos.multiplyScalar(GLOBE_DIST);
const LAND = "#d0d2d6";
const BORDER = "#eceef2";

const paintSea = (ctx, W, H, sea) => {
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, W, H);
};

const createTexture = (sea) => {
  const canvas = document.createElement("canvas");
  canvas.width = 4096;
  canvas.height = 2048;
  paintSea(canvas.getContext("2d"), canvas.width, canvas.height, sea);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.RepeatWrapping; // the shader shifts by LON0; wrapping there with fract() left a seam at 180°
  return tex;
};

// Plain grey land with thin country borders. States have their own map (region/).
const paintLand = (texture, world, sea) => {
  const { width: W, height: H } = texture.image;
  const ctx = texture.image.getContext("2d");
  const at = ([lng, lat]) => [((lng + 180) / 360) * W, ((90 - lat) / 180) * H];
  const states = statesObject(world);
  paintSea(ctx, W, H, sea);
  ctx.beginPath();
  feature(world, states).features.forEach((f) => polygonsOf(f.geometry).forEach((rings) => rings.forEach((ring) => {
    ring.forEach((p, i) => (i === 0 ? ctx.moveTo(...at(p)) : ctx.lineTo(...at(p))));
    ctx.closePath();
  })));
  ctx.fillStyle = LAND;
  ctx.fill("nonzero");
  // a hairline in the land's own colour closes the gaps between neighbouring states
  ctx.strokeStyle = LAND;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.beginPath();
  mesh(world, states, (a, b) => a !== b && a.properties.country !== b.properties.country).coordinates
    .forEach((line) => line.forEach((p, i) => (i === 0 ? ctx.moveTo(...at(p)) : ctx.lineTo(...at(p)))));
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  texture.needsUpdate = true;
};

const vertexShader = /* glsl */ `
  uniform float uMorph;
  varying vec2 vUv;
  varying vec3 vNormal;
  const float PI = 3.141592653589793;
  const float LAT_MIN = ${LAT_MIN.toFixed(6)};
  const float LAT_MAX = ${LAT_MAX.toFixed(6)};
  void main() {
    float lon = (uv.x - 0.5) * 2.0 * PI;
    float lat = (uv.y - 0.5) * PI;
    vec3 s = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
    vec3 p = vec3(lon, log(tan(PI / 4.0 + clamp(lat, LAT_MIN, LAT_MAX) / 2.0)), 1.0);
    vNormal = normalize(mix(s, vec3(0.0, 0.0, 1.0), uMorph));
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(s, p, uMorph), 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uLon0;
  uniform float uMorph;
  varying vec2 vUv;
  varying vec3 vNormal;
  const float PI = 3.141592653589793;
  void main() {
    vec4 c = texture2D(uMap, vec2(vUv.x + uLon0 / (2.0 * PI), vUv.y));
    float light = 0.8 + 0.2 * max(dot(vNormal, normalize(vec3(0.35, 0.45, 1.0))), 0.0);
    gl_FragColor = vec4(c.rgb * mix(light, 1.0, uMorph), 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * @param mode       "3d" | "2d"
 * @param sites      [{ id, name, countryId, lat, lng, status, rooms }]
 * @param selectedId selected site (its marker is marked)
 * @param focusId    site to fly the camera to (flies on change)
 * @param inset      pixels covered by a panel on the right: the map centres in what is left
 * @param sea        water colour, fixed on mount: the container's background, so the flat map has no edge
 * @param fallback   text shown when WebGL is unavailable
 * @param pickRef    receives (clientX, clientY) => { lng, lat } | null
 * The rest (onSelect, onOpenCountry, onGrab, soloId, compact) goes to MarkerLayer.
 */
const GlobeMap = ({ mode = "3d", sites, selectedId, focusId, inset = 0, sea = "#f4f5f9", fallback, pickRef, className = "", ...markerProps }) => {
  const hostRef = useRef(null);
  const markersRef = useRef(null);
  const apiRef = useRef(null);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const sitesRef = useRef(sites);
  sitesRef.current = sites;
  const webgl = useRef(hasWebGL()).current;

  useEffect(() => {
    if (!webgl) return undefined;
    const host = hostRef.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
    camera.position.copy(GLOBE_HOME);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 1.4;
    controls.maxDistance = 8;
    controls.screenSpacePanning = true;

    const texture = createTexture(sea);
    const uniforms = { uMorph: { value: 0 }, uLon0: { value: LON0 }, uMap: { value: texture } };
    const geometry = new THREE.PlaneGeometry(1, 1, 256, 128);
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide });
    const earth = new THREE.Mesh(geometry, material);
    earth.frustumCulled = false; // the bounding sphere is the 1×1 plane's, wrong once displaced
    scene.add(earth);

    let morph = 0;
    let tween = null;
    // Render on demand (docs/decisions/0003-…): the loop below runs only while something moves
    // (a tween, a drag, damping inertia); everything else that changes what is on screen calls wake().
    let raf = 0;
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

    const startTween = ({ toMorph = morph, toPos, toTarget, dur = 1200 }) => {
      tween = {
        t0: performance.now(), dur,
        fromMorph: morph, toMorph,
        fromPos: camera.position.clone(), toPos: toPos || camera.position.clone(),
        fromTarget: controls.target.clone(), toTarget: toTarget || controls.target.clone(),
      };
      wake();
    };

    // camera distance at which the whole flat map fits beside the inset
    const flatDist = () => {
      const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      const usable = Math.max(0.3, 1 - insetRef.current / host.clientWidth);
      return Math.max(FLAT_H / 2 / tan, FLAT_W / 2 / tan / camera.aspect / usable) * 1.03;
    };

    let current = null;
    const setMode = (m) => {
      const flat = m === "2d";
      controls.enableRotate = !flat;
      controls.enablePan = flat;
      controls.minDistance = flat ? 0.4 : 1.4;
      controls.maxDistance = flat ? 14 : 8;
      controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      const toPos = flat ? new THREE.Vector3(0, FLAT_Y, 1 + flatDist()) : GLOBE_HOME.clone();
      const toTarget = flat ? new THREE.Vector3(0, FLAT_Y, 1) : new THREE.Vector3(0, 0, 0);
      // the first view is simply there; only a switch unfolds
      startTween({ toMorph: flat ? 1 : 0, toPos, toTarget, dur: current ? 1200 : 0 });
      current = m;
      touched = false;
    };

    const focus = (siteId) => {
      const s = sitesRef.current.find((x) => x.id === siteId);
      if (!s) return;
      const target = tween ? tween.toMorph : morph;
      const { pos } = surfacePoint(s.lat, s.lng, target);
      if (target > 0.5) {
        startTween({ toPos: new THREE.Vector3(pos.x, pos.y, 2.6), toTarget: new THREE.Vector3(pos.x, pos.y, 1), dur: 900 });
      } else {
        startTween({ toPos: pos.clone().normalize().multiplyScalar(2.2), toTarget: new THREE.Vector3(0, 0, 0), dur: 900 });
      }
    };

    // where a pointer meets the map, for dropping sites on it
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pickSurface = (x, y) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      if (tween || !(Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1)) return null; // NaN while hidden
      raycaster.setFromCamera(ndc, camera);
      return rayToLngLat(raycaster.ray, morph);
    };
    for (const type of ["start", "change", "end"]) controls.addEventListener(type, wake);
    const el = renderer.domElement;
    let touched = false; // the user has panned or zoomed since the last mode switch
    controls.addEventListener("start", () => { touched = true; });
    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.setViewOffset(w, h, insetRef.current / 2, 0, w, h); // shifts the picture left of the panel
      // an untouched flat map keeps fitting its box
      if (current === "2d" && !touched && !tween) camera.position.set(0, FLAT_Y, 1 + flatDist());
      wake(); // setSize clears the canvas
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const v = new THREE.Vector3();
    const tick = () => {
      raf = 0;
      let moving = false; // ask for another frame only while this one changed the view
      if (tween) {
        moving = true;
        const t = tween.dur ? Math.min(1, (performance.now() - tween.t0) / tween.dur) : 1;
        const k = easeInOutCubic(t);
        morph = THREE.MathUtils.lerp(tween.fromMorph, tween.toMorph, k);
        // interpolate direction and distance separately so the camera never cuts through the globe
        const fromLen = tween.fromPos.length();
        const toLen = tween.toPos.length();
        camera.position.copy(tween.fromPos).lerp(tween.toPos, k);
        if (camera.position.lengthSq() > 1e-6) camera.position.setLength(THREE.MathUtils.lerp(fromLen, toLen, k));
        controls.target.copy(tween.fromTarget).lerp(tween.toTarget, k);
        if (t >= 1) tween = null;
      } else {
        moving = controls.update();
      }
      uniforms.uMorph.value = morph;
      camera.lookAt(controls.target);

      const w = host.clientWidth;
      const h = host.clientHeight;
      markersRef.current?.update((site) => {
        const { pos, normal } = surfacePoint(site.lat, site.lng, morph);
        const visible = v.copy(camera.position).sub(pos).dot(normal) > 0;
        v.copy(pos).project(camera);
        return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible };
      });
      renderer.render(scene, camera);
      if (moving) wake();
    };
    resize(); // sizes the canvas and asks for the first frame

    apiRef.current = { setMode, focus, wake, resize };
    if (pickRef) pickRef.current = pickSurface;

    let live = true;
    loadMap("world-states").then((world) => {
      if (!live) return;
      paintLand(texture, world, sea);
      wake();
    }, (e) => console.warn("[globe] boundary file unavailable, the map stays empty", e));

    return () => {
      live = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      geometry.dispose();
      material.dispose();
      texture.dispose();
      renderer.dispose();
      el.remove();
      apiRef.current = null;
      if (pickRef) pickRef.current = null;
    };
    // the scene is built once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { apiRef.current?.setMode(mode); }, [mode]);
  useEffect(() => { if (focusId) apiRef.current?.focus(focusId); }, [focusId]);
  useEffect(() => { apiRef.current?.resize(); }, [inset]);

  if (!webgl) return <div className={`globe globe--fallback ${className}`}>{fallback}</div>;
  return (
    <div className={`globe ${className}`} style={{ background: sea }}>
      <div ref={hostRef} className="globe__canvas" />
      <MarkerLayer ref={markersRef} sites={sites} selectedId={selectedId} {...markerProps} />
    </div>
  );
};

export default GlobeMap;
