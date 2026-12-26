# Third-Party Notices

This project integrates the following third-party / reference components:

1. **Desktop overlay mechanics, configurable pointer dot & idle catch choreography**
   - Inspired by and adapted from [`0xlau/CatCursor`](https://github.com/0xlau/CatCursor) (MIT License) including [PR #1 (`Add a configurable pointer dot and let the cat catch it at rest`)](https://github.com/0xlau/CatCursor/pull/1): configurable pointer dot (`Small / Medium / Large`), click shrink & spring rebound, contextual cursor glyphs (text caret, zoom lens, resize arrows), chase jump smoothing, diagonal cornering & hind-leg drag stepping, sprint coasting with glance-back, 1-second idle dot pin/scoop/sleep with settling gestures & dream flicks, gentle-nudge wake search, taskbar/window-button/text-line clearance, and system surface yielding (`src/engine/pointerFeedback.ts`, `src/engine/overlayChoreography.ts`, `src/overlay.ts`, and `src-tauri/src/win32/`).

2. **Core animation & audio assets (`src/engine/catcursor/`)**
   - `pose.js`, `rig.js`, `clips.js`, `dog.js`, `pug.js`, `dachshund.js`, `golden.js`, `hamster.js`, `rabbit.js`, `controller.js`, and `sounds.json` (65 real MP3 buffers across 10 animal voice banks + 13 loop regions) were integrated at the explicit direction of the repository owner with reference to `cat-cursor-xi.vercel.app`.
   - Note: These assets are distinct from the MIT-licensed wrapper code in `0xlau/CatCursor`; please ensure repository visibility and redistribution rights match your licensing terms.
