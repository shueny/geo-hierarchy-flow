# 0004 — Offline region map, and dragging sites onto the maps

Status: accepted for the demo (Dec 2026)

## Context

Sites have to be shown on, and dragged onto, a world map down to state or county, on networks without internet access. Boundaries therefore ship with the app (`public/maps`) and no map service is called.

## Region map

| Option | Fits | Price |
|---|---|---|
| **R3F flat shapes (picked)** | already in the bundle; same greys as the world map | own fitting, labels and picking code |
| Leaflet | 2D only; reads GeoJSON from our files | 42.6 kB gzip for `leaflet.js` |
| MapLibre GL | reads GeoJSON, clusters, takes street tiles | another WebGL engine beside three.js; not measured |

Leaflet and MapLibre both work offline with local data, so "offline" was not a reason to reject either. The pick rests on reuse: this app already renders with three.js.

## Dragging

| Option | Finding |
|---|---|
| **Pointer events (picked)** | one hook serves list cards and map markers, mouse and touch |
| HTML5 drag and drop | needs DOM elements: fine for the rings, but not for the WebGL markers the globe had when this was decided. Browser-drawn drag image; live coordinates only through `dragover` |
| dnd-kit | same DOM requirement, plus 13.5 kB gzip for `@dnd-kit/core` |

A drop is stored as longitude / latitude, never pixels, so pins survive resizing, rotating and switching maps. Region names are derived from the coordinates.

## Price

- JS 333.5 → 310.6 kB gzip (region map, placement and markers together): the bundled 110m country file is gone from the script. No new dependency.
- Boundary files: 2.61 MB, 0.8 MB gzip, fetched once.

## Pitfalls

- A marker is rarely grabbed at its exact centre. `foot` in `useDragToMap` carries the offset, or every small move would jump.
- Markers are DOM above the canvas, so they forward `wheel` to it; otherwise zooming stops wherever a ring is.
- Simplified coastlines miss some real places (Manhattan resolves to New Jersey). Real use should save the region the user confirmed.

## Revisit when

- street-level maps are needed → MapLibre with local tiles;
- dozens of sites share a county → the merged ring's list needs search;
- districts are wanted again (Taiwan had them until Dec 2026, dropped by request) → one file per country, loaded on opening it.
