// Shared by the vertex shader (GLSL copy in GlobeMap.jsx) and the marker/label code,
// so markers ride the same surface while it morphs between sphere and plane.
import * as THREE from "three";

// Longitude at the centre of the flat map: the Americas left, Asia right.
export const LON0 = THREE.MathUtils.degToRad(11);

// The flat map is Mercator, cut where nothing but ice is left (mirrored in GlobeMap's shader).
export const LAT_MIN = THREE.MathUtils.degToRad(-58);
export const LAT_MAX = THREE.MathUtils.degToRad(84);
export const flatY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.min(LAT_MAX, Math.max(LAT_MIN, lat)) / 2));
const flatLat = (y) => 2 * Math.atan(Math.exp(y)) - Math.PI / 2;

export const wrapPi = (a) => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

/**
 * Point on the morphing surface.
 * m = 0 → unit sphere, m = 1 → plane z = 1 spanning [-π, π] × [flatY(LAT_MIN), flatY(LAT_MAX)].
 * `lift` pushes the point out along the surface normal (markers float above the ground).
 */
export const surfacePoint = (latDeg, lngDeg, m, lift = 0) => {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const lon = wrapPi(THREE.MathUtils.degToRad(lngDeg) - LON0);
  const s = new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
  const p = new THREE.Vector3(lon, flatY(lat), 1);
  const n = s.clone().lerp(new THREE.Vector3(0, 0, 1), m).normalize();
  return { pos: s.lerp(p, m).addScaledVector(n, lift), normal: n };
};

/**
 * The inverse, for dropping things on the map: where a ray { origin, direction } meets the globe
 * (m < 0.5) or the flat map, as { lng, lat } in degrees. null when it misses.
 */
export const rayToLngLat = ({ origin, direction }, m) => {
  let lon;
  let lat;
  if (m >= 0.5) {
    const t = (1 - origin.z) / direction.z;
    if (!(t > 0)) return null;
    lon = origin.x + direction.x * t;
    lat = flatLat(origin.y + direction.y * t);
    if (Math.abs(lon) > Math.PI || lat < LAT_MIN || lat > LAT_MAX) return null;
  } else {
    const b = origin.dot(direction);
    const d = b * b - (origin.lengthSq() - 1);
    if (d < 0 || -b - Math.sqrt(d) <= 0) return null;
    const p = origin.clone().addScaledVector(direction, -b - Math.sqrt(d));
    lon = Math.atan2(p.x, p.z);
    lat = Math.asin(Math.max(-1, Math.min(1, p.y)));
  }
  return { lng: THREE.MathUtils.radToDeg(wrapPi(lon + LON0)), lat: THREE.MathUtils.radToDeg(lat) };
};

/**
 * Unwraps a ring's longitudes so consecutive points never jump by more than 180°.
 * Rings that cross the antimeridian (Russia, Fiji) would otherwise be filled as a
 * band across the whole map.
 */
export const unwrapRing = (ring) => {
  let prev = null;
  return ring.map(([lng, lat]) => {
    let x = lng;
    if (prev !== null) {
      while (x - prev > 180) x -= 360;
      while (x - prev < -180) x += 360;
    }
    prev = x;
    return [x, lat];
  });
};

export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
