# 0006 — Network topology editor

Status: accepted for the demo (Dec 2026). Covers `src/topology/`.

## Rendering

React Flow, for the reasons and with the pitfalls of [0005](0005-floor-plan-editor.md). Cytoscape.js and JointJS were considered on their feature lists only: both bring graph layouts, both are a second graph library beside one that already draws, connects and selects nodes here.

## Layout

A small tidy tree in `topoMath.js` (breadth first from the firewall) instead of dagre or elkjs. The map is a tree with a few cross links, and no dependency is added. Lines may cross boxes when cross links span levels.

## Whose data

Devices, status and probed links belong to the backend and are read-only. The user's document holds only positions, hand-drawn links, accepted port changes, frames and probe settings. A new probe therefore never overwrites manual work, and a manual link never hides what the probe saw.

## Price

JS 326.9 → 334.7 kB gzip. No new dependency.

## Revisit when

- maps pass roughly a hundred devices, or need rings and meshes laid out → try elkjs;
- two devices need several parallel links (one is allowed now).
