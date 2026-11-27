# December Together
**A little warmth in a big internet.**

A premium cozy Christmas miniature village: original stylized low-poly art, orthographic isometric 2.5D, continuous snowfall, warm windows, Christmas instrumental music, full-canvas interaction, native WebGPU/WGSL and data-oriented ECS. Claude leads and implements; Codex executes scoped tasks; Blender is the art production environment. Target: Christmas 2026.

**Status (2026-11-27):** Golden Scene "The First Snow" runs in the browser on native WebGPU (cottage, hero tree, forest, lanterns, GPU snowfall, smoke, canvas UI, procedural music). Golden art is **awaiting owner approval**. Measured numbers, limitations and open decisions are in [planning/REPORT-2026-11-27.md](planning/REPORT-2026-11-27.md). Start with [START_HERE.md](START_HERE.md).

```powershell
npm ci
npm run dev        # http://localhost:5173 (needs a WebGPU browser: Chrome/Edge 113+)
npm test           # unit tests;  npx playwright test  # browser tests (Edge)
npm run build      # dist/ ; DT_BASE=/december-together/ for GitHub Pages
```
Benchmark lab (opt-in): `http://localhost:5173/benchmark.html`. Assets: `tools/asset-factory/` (Blender 5.3, `blender -b --python`).

## Authoritative documents
- [Product and scope](docs/PRODUCT.md)
- [Art Bible and review gate](docs/ART_BIBLE.md)
- [Visual references](docs/ART_REFERENCES.md)
- [Engine, snowfall and canvas UI](docs/ENGINE.md)
- [Assets, audio and rights](docs/ASSETS.md)
- [Claude/Codex studio and MCP](docs/STUDIO.md)
- [Performance and benchmarks](docs/PERFORMANCE.md)
- [Release and GitHub](docs/RELEASE.md)
- [Execution backlog](planning/BACKLOG.md)

No additional paid services or assets. Source-code MIT is proposed, not automatically granted; owner must confirm licensing before publication. Reference images remain on their original sites.
