# Environment record (DT-01)

Tested on 2026-11-27 by Claude on the owner's workstation. Only what was actually executed is marked PASS.

| Item | Version / detail | Status | Evidence |
|---|---|---|---|
| OS | Windows 11 Pro for Workstations 10.0.26320 | — | `ver` |
| CPU / RAM | AMD Ryzen 7 7735HS (16 threads), 15.2 GB | — | CIM query |
| GPUs | NVIDIA GeForce RTX 4060 Laptop (driver 32.0.15.9649); AMD Radeon integrated | — | CIM query |
| Git | 2.48.1.windows.1 | PASS | repo initialised, checkpoint `eee6405` on `main`, work on `dt/p0-golden-scene` |
| Node / npm | 24.22.1 / 11.4.2 | PASS | `npm install`, `npm ci` in worktrees |
| TypeScript / Vite / Vitest | 7.0.2 / 8.4.0 / 5.1.2 (exact pins) | PASS | `npx tsc --noEmit`, `npm test` |
| Playwright | @playwright/test 1.65.1, channel `msedge` (Edge 159.0.4402.13, installed) | PASS | headless Edge exposes WebGPU on the NVIDIA adapter (`vendor: nvidia, architecture: lovelace`, `timestamp-query` available) |
| Blender | 5.3.0 (Steam install, `C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe`) | PASS (background + bpy) | smoke render, 3 cottage blockouts, golden candidate, 10 props, GLB export |
| Blender MCP (`mcp-for-blender`) | not installed; `uv`/`uvx` not installed | BLOCKED | MCP servers only load at session start, so even a fresh registration could not be used in this session. Fallback per STUDIO §2: `blender -b --python` + bpy scripts, renders inspected as PNG. |
| Codex CLI | codex-cli 0.171.0, existing login (no API key) | PASS via CLI fallback | `codex exec -s read-only` smoke test; scoped tasks DT-04, DT-06a, DT-10 ran with `-s workspace-write` in their own git worktrees |
| Codex MCP in Claude | not registered | NOT USED | STUDIO §3 fallback (`codex exec`) used instead |
| Playwright MCP | not registered | NOT USED | `@playwright/test` runs the real browser directly |
| ffmpeg | present (winget) | not needed yet | — |
| Paid services / API keys / billing | none added | PASS | no secrets in repo; `.gitignore` covers `.env`, `.mcp.json`, local settings |

## Known environment issues and workarounds

- **Windows drive-letter case:** a shell opened at `d:\…` while modules resolve to `D:\…` makes Vitest load twice ("failed to find the current suite"). `npm test` runs `tools/vitest.mjs`, which normalises the drive letter.
- **Codex sandbox and git worktrees:** in `workspace-write` mode Codex cannot write the shared `.git/worktrees/*/index`. Codex leaves changes uncommitted; Claude reviews and commits.
- **Codex default config** is `danger-full-access` with `approval_policy = never`. Delegated runs always override this with `-s workspace-write` (or `read-only`).
- **Parallel Playwright runs:** each worktree uses its own port (`DT_PORT`) and `reuseExistingServer: false`, so a test can never hit another worktree's dev server.
- **Headless vs headed:** screenshots come from headless Edge on the hardware adapter. Final performance numbers must be taken headed (PERFORMANCE.md).

## Enabling Blender MCP later (owner action, optional)

Install `uv` (`winget install --id=astral-sh.uv -e`), review the upstream add-on (`ahujasid/mcp-for-blender`) and register it per STUDIO §2. Then start a new Claude session so the tools load. The bpy pipeline in `tools/asset-factory/` keeps working either way.
