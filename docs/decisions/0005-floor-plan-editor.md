# 0005 — Floor plan editor on React Flow

Status: accepted for the demo (Dec 2026). Covers `src/plan/`.

## Context

Settings need an editor in which each area gets a range on a base drawing, its racks stand inside that range, and aisles, blocks, doors and columns can be added. Selecting, box-selecting, moving, resizing, snapping and zooming are all expected.

| Option | Finding |
|---|---|
| **React Flow (picked)** | already in the bundle and used for the hall's 2D plan; selection box, multi-drag, snapping, resizing, arrow keys and zoom are built in |
| Plain SVG with own pointer code | full control, but every item in that list would be ours to write and keep accessible |
| Konva (canvas) | made for drawing editors; a new dependency, and canvas items have no DOM for focus or tests |

Only React Flow was tried in code; the other two were judged on what they provide.

## How it is split

- `planMath.js` holds the plan and every rule (ranges, collisions, alignment). No React; unit tested.
- React Flow only moves its own copy while dragging. The end of a move goes through `moveItems`; a refused move rebuilds the nodes from the plan.
- Marking a range is our own overlay above the canvas: React Flow has no "draw a rectangle" gesture.

## Price

JS 311.0 → 320.8 kB gzip. No new dependency.

## Pitfalls

- Rebuilt nodes must keep `measured`, or React Flow treats them as inside every selection box.
- Lengths are whole units (`units()`): in floating point, touching racks overlap.

## Revisit when

- base drawings come from uploaded CAD / PDF files;
- a floor holds many hundreds of racks (measure dragging first).
