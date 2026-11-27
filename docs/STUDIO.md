# MCP local setup — Claude Code + Codex + Blender

This is a setup guide, not an installer. Commands are examples carried forward from the previous starter; verify current upstream documentation and CLI help before use. Not executed on your machine. Start in repository root on Windows PowerShell. Confirm CLI syntax with `--help`, installed versions and existing authenticated plans. Do not paste credentials into the repository. No separate API billing required by this design; actual model usage depends on your access.

## 1. Prerequisites
Install current supported Node LTS, Git, Blender, Claude Code and Codex CLI from official instructions. Use native Windows CLI if available; if using WSL ensure Blender bridge and filesystem paths are reachable from the same environment, otherwise use native setup. Install uv from its official source (example `winget install --id=astral-sh.uv -e`). Verify `git --version`, `node --version`, `npm --version`, `uv --version`, `claude --version`, `codex --version`, actual Blender path. Use existing login; no paid API key needed if supported by your CLI account. Do not expose any local MCP port externally.

## 2. Blender MCP
Review upstream https://github.com/ahujasid/mcp-for-blender (community project, not Blender Foundation). Inspect addon and permissions before running; Python execution is powerful. The current upstream setup command is:

```powershell
uvx mcp-for-blender setup
```

This may configure clients automatically. Check resulting changes before accepting; do not add duplicates. Enable its addon and start local server in Blender according to installed version's README, usually via viewport sidebar. If manual registration needed:

```powershell
claude mcp add --transport stdio --scope local --env DISABLE_TELEMETRY=true blender -- uvx mcp-for-blender
codex mcp add blender --env DISABLE_TELEMETRY=true -- uvx mcp-for-blender
```

Check exact `--env` and package version with CLI help/upstream. Pin a tested release rather than using floating latest thereafter. Do not enable optional remote asset generation integrations or paid APIs. Use localhost only; if connection fails verify Blender server running, actual port and environment; do not disable firewall/security. Smoke test: inspect empty scene, create temporary cube, render preview, delete temporary object after review. Save test in scratch directory. If MCP unavailable, use Blender background mode + bpy scripts and inspect PNGs locally. No simultaneous editing of the same scene.

## 3. Claude → Codex
```powershell
claude mcp add --transport stdio --scope local codex -- codex mcp-server
```

Use MCP tool discovery to inspect available names and arguments; do not assume tool schema. Delegate a small read-only task first, then a workspace-scoped write task. Set working directory to assigned worktree and keep sandbox/approval policy intact. Use existing authenticated Codex session; do not add Agents SDK/API as a dependency. If MCP session startup or timeout fails, fallback to `codex exec --help` then `codex exec` with bounded prompt from task file in assigned worktree (review CLI permissions and flags). Claude checks returned diff/evidence and retains responsibility. No recursive agent invocation.

## 4. Browser MCP
```powershell
claude mcp add --transport stdio --scope local playwright -- npx -y @playwright/mcp@latest
codex mcp add playwright -- npx -y @playwright/mcp@latest
```

Use trusted package source, pin tested version after setup. On Windows native shell wrappers may be required (`cmd /c npx ...` per Claude docs); only use if direct stdio launch fails. Use isolated test browser profile, not personal logged-in profile. Check actual GPU adapter with secure localhost context; screenshot/interaction smoke test. Browser headless/software adapter may differ from hardware; use headed browser for final performance. Do not force unsupported/unsafe flags. Playwright test bridge is dev-only, exposes state/bounds not arbitrary eval.

## 5. Verify and record
`claude mcp list`, `codex mcp list`, in Claude `/mcp`, in Codex `/mcp` if supported. Confirm tools discovered, permissions, harmless calls work and actual returned screenshot; run one task through Codex and record status. Save versions, OS, install path (redact sensitive paths), pass/fail, error and fallback in `planning/ENVIRONMENT.md` (create during work). Do not mark setup passed until tested. Examples in `config/` are deliberately inactive; never commit credentials or auto-approval settings.


## 6. Collaboration and evidence
Claude is active creative/technical lead; directly models/refines, codes, reviews, integrates. Codex executes scoped engineering/technical-art tasks. Assign task ID, objective, files/worktree, dependencies, reference IDs, acceptance criteria, output evidence. Use local CLI and Markdown/JSON rather than custom MCP infrastructure; no recursive delegation. Single writer per Blender scene. Preserve user changes and use a reversible Git checkpoint. After task, report changed files, commands, actual pass/fail, render paths and limitations. Claude reviews independent evidence; no invented results. Three automated art refinement cycles maximum, then show unresolved comparison and request owner decision. Owner approves golden assets/scene and remote publication. No secrets in task logs. If tools unavailable, use background Blender + bpy and CLI; record blockers and continue unblocked work.
