# 0004 — Offline region map, and dragging sites onto the maps

Status: accepted for the demo (Dec 2026)

## Context

Sites have to be shown on, and dragged onto, a world map down to state / county / district, on networks without internet access. Boundaries therefore ship with the app (`public/maps`) and no map service is called.

## Region map

| Option | Fits | Price |
|---|---|---|
| **R3F extruded shapes (picked)** | already in the bundle; same look as the hall | own fitting, labels and picking code |
| Leaflet | 2D only; reads GeoJSON from our files | 42.6 kB gzip for `leaflet.js` |
| MapLibre GL | reads GeoJSON, extrudes, clusters, takes street tiles | another WebGL engine beside three.js; not measured |

Leaflet and MapLibre both work offline with local data, so "offline" was not a reason to reject either. The pick rests on reuse: this app already renders with three.js.

## Dragging

| Option | Finding |
|---|---|
| **Pointer events (picked)** | one 60-line hook serves list cards, region pins and globe markers, mouse and touch |
| HTML5 drag and drop | the thing dragged must be a DOM element; globe markers are WebGL meshes |
| dnd-kit | same limit, plus 13.5 kB gzip for `@dnd-kit/core` |

A drop is stored as longitude / latitude, never pixels, so pins survive resizing, rotating and switching maps. Region names are derived from the coordinates.

## Price

- JS 333.5 → 350.3 kB gzip (region map and placement together), no new dependency.
- Boundary files: 2.98 MB, 0.91 MB gzip, fetched once.

## Pitfalls

- A pin's label is grabbed above its foot. Dropping by pointer position made every move jump north; `foot` in `useDragToMap` carries the offset.
- Region pin labels sit inside the canvas wrapper, so their `pointerdown` must not reach OrbitControls.
- Simplified coastlines miss some real places (Manhattan resolves to New Jersey). Real use should save the region the user confirmed.

## Revisit when

- street-level maps are needed → MapLibre with local tiles;
- dozens of sites share a region → clustering;
- a second country needs districts → one file per country, loaded on opening it.
