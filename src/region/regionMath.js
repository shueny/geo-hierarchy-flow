// Pure geometry for the region map: no three.js, no DOM.
// Features in, plan coordinates out: x grows east, y grows north, centred on (0, 0).
const RAD = Math.PI / 180;
const mercator = ([lng, lat]) => [lng * RAD, Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))];

export const polygonsOf = (geometry) =>
  geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];

const ringArea = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(a) / 2;
};

const boxOf = (points) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  points.forEach(([x, y]) => {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  });
  return b;
};

const inverseMercator = ([x, y]) => [x / RAD, (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD];
const NEAR = 12 * RAD;

// The mainland: boxes closer than NEAR belong together, and the group with the most area wins.
// Otherwise French Guiana would push France into a corner.
const mainGroup = (polygons) => {
  const items = polygons.map((rings) => ({ rings, box: boxOf(rings[0]), area: ringArea(rings[0]) }));
  const groups = [];
  while (items.length) {
    const group = [items.pop()];
    for (let i = 0; i < group.length; i++) {
      const [ax0, ay0, ax1, ay1] = group[i].box;
      for (let j = items.length - 1; j >= 0; j--) {
        const [bx0, by0, bx1, by1] = items[j].box;
        if (Math.max(ax0 - bx1, bx0 - ax1, ay0 - by1, by0 - ay1) < NEAR) group.push(...items.splice(j, 1));
      }
    }
    groups.push(group);
  }
  const area = (g) => g.reduce((sum, p) => sum + p.area, 0);
  return groups.reduce((a, b) => (area(b) > area(a) ? b : a)).map((p) => p.rings);
};

/**
 * Fits features into a width × height plan. Far-off islands must not shrink the mainland, so the
 * fit only looks at polygons holding at least 1% of the total area, and of those at the main
 * group; anything that then falls well outside the plan (Dongsha, French Guiana) is dropped.
 */
export const fitRegions = (features, width, height) => {
  const lngs = features.flatMap((f) => polygonsOf(f.geometry).map((rings) => rings[0][0][0]));
  // a country on both sides of 180° (Russia, Fiji) is laid out east of it in one piece
  const across = lngs.some((x) => x > 150) && lngs.some((x) => x < -150);
  const project = ([lng, lat]) => mercator([across && lng < 0 ? lng + 360 : lng, lat]);
  const projected = features.map((f) => ({
    feature: f,
    polygons: polygonsOf(f.geometry).map((rings) => rings.map((r) => r.map(project))),
  }));
  const all = projected.flatMap((p) => p.polygons);
  const total = all.reduce((sum, rings) => sum + ringArea(rings[0]), 0);
  const main = mainGroup(all.filter((rings) => ringArea(rings[0]) >= total * 0.01));
  const [x0, y0, x1, y1] = boxOf(main.flatMap((rings) => rings[0]));
  const scale = Math.min(width / (x1 - x0), height / (y1 - y0));
  const place = ([x, y]) => [(x - (x0 + x1) / 2) * scale, (y - (y0 + y1) / 2) * scale];
  const limitX = width * 0.65;
  const limitY = height * 0.65;
  const regions = projected
    .map(({ feature, polygons }) => ({
      feature,
      polygons: polygons
        .map((rings) => rings.map((r) => r.map(place)))
        .filter(([outer]) => outer.every(([x, y]) => Math.abs(x) <= limitX && Math.abs(y) <= limitY)),
    }))
    .filter((r) => r.polygons.length > 0);
  return {
    regions,
    toPlan: (lng, lat) => place(project([lng, lat])),
    fromPlan: (x, y) => {
      const [lng, lat] = inverseMercator([x / scale + (x0 + x1) / 2, y / scale + (y0 + y1) / 2]);
      return { lng: lng > 180 ? lng - 360 : lng, lat };
    },
  };
};

export const inRings = ([x, y], rings) => {
  let inside = false;
  rings.forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  });
  return inside;
};

const segmentDistance = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

const edgeDistance = (p, rings) => {
  let d = Infinity;
  rings.forEach((ring) => {
    for (let i = 1; i < ring.length; i++) d = Math.min(d, segmentDistance(p, ring[i - 1], ring[i]));
  });
  return d;
};

/** Label spot: the grid point deepest inside the largest polygon. A centroid would put New Taipei's name on Taipei. */
export const labelPoint = (polygons) => {
  const rings = polygons.reduce((a, b) => (ringArea(b[0]) > ringArea(a[0]) ? b : a));
  const [x0, y0, x1, y1] = boxOf(rings[0]);
  const N = 16;
  let best = { p: [(x0 + x1) / 2, (y0 + y1) / 2], d: -1 };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const p = [x0 + ((i + 0.5) / N) * (x1 - x0), y0 + ((j + 0.5) / N) * (y1 - y0)];
      if (!inRings(p, rings)) continue;
      const d = edgeDistance(p, rings);
      if (d > best.d) best = { p, d };
    }
  }
  return best.p;
};

const boxes = new WeakMap();
const featureBox = (f) => {
  if (!boxes.has(f)) boxes.set(f, boxOf(polygonsOf(f.geometry).flatMap((rings) => rings[0])));
  return boxes.get(f);
};

/**
 * Which feature holds this point. Simplified coastlines can leave a real place just outside its
 * polygon (Manhattan does), so fall back to the nearest edge within maxDeg degrees; else null.
 */
export const locate = (features, lng, lat, maxDeg = 0.3) => {
  const p = [lng, lat];
  const near = features.filter((f) => {
    const [x0, y0, x1, y1] = featureBox(f);
    return lng >= x0 - maxDeg && lng <= x1 + maxDeg && lat >= y0 - maxDeg && lat <= y1 + maxDeg;
  });
  const hit = near.find((f) => polygonsOf(f.geometry).some((rings) => inRings(p, rings)));
  if (hit) return hit;
  let best = { f: null, d: maxDeg };
  near.forEach((f) => polygonsOf(f.geometry).forEach((rings) => {
    const d = edgeDistance(p, rings);
    if (d < best.d) best = { f, d };
  }));
  return best.f;
};

/** Greedy colouring: index per feature, never shared by two neighbours while colours last. */
export const colourIndexes = (neighbours, colours) => {
  const out = [];
  neighbours.forEach((list, i) => {
    const used = new Set(list.map((n) => out[n]));
    let c = i % colours;
    for (let k = 0; k < colours && used.has(c); k++) c = (c + 1) % colours;
    out[i] = c;
  });
  return out;
};
