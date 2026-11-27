# GitHub repository and deployment

Create an empty repo via GitHub UI, choose visibility and owner. Public Pages is the proposed free hosting route; keep repo private until licenses and owner approval if desired. From extracted root (after `git init -b main`, add and commit as START_HERE):

```powershell
git remote add origin https://github.com/YOUR_USERNAME/december-together.git
git remote -v
git push -u origin main
```

Replace YOUR_USERNAME; authenticate using Git Credential Manager or `gh auth login` if already installed. No token in command history, no credentials in repository. If origin exists check before changing. Do not push until owner approves publication and licenses. GitHub CLI alternative (owner runs after auth): `gh repo create december-together --public --source=. --remote=origin --push`. Choose one method, not both. No repo or remote is created by this archive.

## Git workflow
Branch from main; use worktrees for concurrent agent tasks. `git worktree add ../december-DT-001 -b feat/DT-001 main`. Commit scoped changes; Claude reviews local diff and tests; owner approves remote PR/push. Protect main when plan supports; no force pushes. Use the backlog and task acceptance criteria; create milestones and issues from planning/BACKLOG.md, manually or `gh issue create` after owner authorizes. Don't create duplicate issues. No active CI yet because app does not exist; sample workflow in config/github-pages.example.yml must be reviewed and activated only after implementation and build succeed.

## Pages when ready
1. Implement a single Vite application and npm lockfile; define root scripts `typecheck`, `test`, `build` (build should emit `dist`). Ensure `npm ci` works. Vite base `/december-together/` or configure dynamic base at build for repo path; root domain `/` only if actual site root. Use relative asset URLs/import.meta.env.BASE_URL. Use hash routing `#/benchmark` and `#/assets` or explicit static HTML entries, not server rewrite assumptions. Test refresh and asset fetches at subpath.
2. Copy `config/github-pages.example.yml` into `.github/workflows/pages.yml`, review action versions from official docs; use current supported Node LTS and pinned actions/lockfile. Enable Pages source GitHub Actions in repo Settings → Pages. Ensure no secrets/asset licensing problems and CI build tested locally.
3. Push owner-approved commit, check Actions logs and Pages deployment URL, test HTTPS and GPU feature detection. Do not treat green CI as GPU benchmark. Check Chrome/Edge and other supported browsers on hardware; test 404, unsupported GPU, audio, storage, resize, touch, reload. Rollback by reverting faulty commit/redeploying last known good build.
4. Publish release notes, actual screenshots, measured metrics and known limitations; add asset credits, license decisions and accessibility note. No fabricated badges or metrics. Tag `v0.1.0` only when approved. GitHub Pages is static; shared backend requires independent implementation. Check current [official Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), applicable terms and Actions allowances; no paid upgrades. Avoid deploying large source .blend and unneeded previews/audio in web dist. No custom domain purchase.

## Manual release flow

`.github/workflows/release.yml` verifies a pushed semantic-version tag, runs the typecheck, unit tests and production build, packages `dist/`, then creates or updates the matching GitHub Release. It does not commit, tag or push anything on your behalf.

Before publishing, review owner approval, asset licences, screenshots and the known limitations in `planning/REPORT-2026-11-27.md`. Then run these commands from the approved commit:

```powershell
npm ci
npm run typecheck
npm test
npm run build

git status
git add .
git commit -m "release: v0.1.0"
git tag -a v0.1.0 -m "December Together v0.1.0"
git push origin HEAD
git push origin v0.1.0
```

Pushing `v0.1.0` starts the release workflow. Alternatively, open GitHub Actions → `Release` → `Run workflow` and enter an already pushed tag. The workflow needs the repository's default `GITHUB_TOKEN`; no personal token or secret is written to the repository. GitHub Pages deployment remains handled separately by `pages.yml` when the approved commit reaches `main`.
