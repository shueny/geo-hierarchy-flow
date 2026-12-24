// Pure layout for the ring markers: which sites share a ring, and where each label fits.
export const RING_RADIUS = 24;
const MERGE_PX = 44; // closer than this, rings would sit on each other

/**
 * Sites of one country whose rings would overlap become one ring.
 * @param points [{ site, x, y }] in pixels
 * @param soloId a site that always keeps its own ring (the one being placed)
 * @returns [{ key, sites, x, y }]
 */
export const clusterPoints = (points, soloId = null) => {
  const out = [];
  points.forEach(({ site, x, y }) => {
    const host = site.id === soloId ? null : out.find((c) =>
      !c.solo && c.countryId === site.countryId && Math.hypot(c.x - x, c.y - y) < MERGE_PX);
    if (!host) {
      out.push({ countryId: site.countryId, solo: site.id === soloId, sites: [site], x, y });
      return;
    }
    const n = host.sites.push(site);
    host.x += (x - host.x) / n;
    host.y += (y - host.y) / n;
  });
  return out.map(({ sites, x, y }) => ({ key: sites.map((s) => s.id).join(), sites, x, y }));
};

const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Right of the ring if it is free there, else left, below or above; right again when nothing is.
 * @param items [{ x, y, width }] label width in pixels
 * @param mapWidth labels stay inside 0…mapWidth
 */
export const labelSides = (items, mapWidth = Infinity) => {
  const R = RING_RADIUS + 4;
  const rings = items.map(({ x, y }) => [x - RING_RADIUS, y - RING_RADIUS, x + RING_RADIUS, y + RING_RADIUS]);
  const taken = [];
  return items.map(({ x, y, width }, i) => {
    const boxes = {
      right: [x + R, y - 18, x + R + width, y + 18],
      left: [x - R - width, y - 18, x - R, y + 18],
      below: [x - width / 2, y + R, x + width / 2, y + R + 34],
      above: [x - width / 2, y - R - 34, x + width / 2, y - R],
    };
    const free = (box) => box[0] >= 0 && box[2] <= mapWidth && !rings.some((r, j) => j !== i && overlap(box, r)) && !taken.some((b) => overlap(box, b));
    const side = Object.keys(boxes).find((k) => free(boxes[k])) ?? "right";
    taken.push(boxes[side]);
    return side;
  });
};
