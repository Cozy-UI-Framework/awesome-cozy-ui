# Contributing to Awesome Cozy UI

Thank you for sharing what you built with [Cozy UI](https://github.com/Cozy-UI-Framework/cozy-ui)!

Every project listed here must be **open-source**, **playable or inspectable live**, and **verifiably built with Cozy UI**. Both pull requests and GitHub Issues are automatically verified by CI.

## Eligibility requirements

1. **Public GitHub repository** with an **OSI-approved open-source license** (e.g. `MIT`, `Apache-2.0`, `BSD-3-Clause`, `MPL-2.0`, `GPL-3.0`, `ISC`, `Unlicense`, `Zlib`, `CC0-1.0`) detectable via GitHub's license API.
2. **Live HTTPS URL** (`liveUrl`) where anyone can play or test the app without a paywall (returns HTTP 200/3xx; no `localhost` or private IPs).
3. **Verifiable Cozy UI usage** in the repository:
   - `@0xtrou/cozy-ui` or `@0xtrou/cozy-ui/spatial` in `package.json`, **or**
   - Cozy UI shadcn GitHub Registry items (`Cozy-UI-Framework/cozy-ui/...` or legacy `@cozy/...`) in `components.json` or source files, **or**
   - Cozy UI stylesheet/tokens (`cozy.css`, `cz-button`, `cz-card`, `data-palette`).
   - Optionally point `cozyProofPath` at the exact file in your repo (for example `package.json`, `apps/web/package.json`, or `src/App.tsx`).
4. **Clear, honest description**: concise 1-sentence tagline (10–200 characters) and up to 5 lowercase tags.

## Two ways to submit

### Option A — Submit via GitHub Issue (no Git setup needed)

1. Open the **[Submit a Cozy UI Project](https://github.com/Cozy-UI-Framework/awesome-cozy-ui/issues/new?template=submit-project.yml)** issue form.
2. Fill in every field (repo URL, live URL, license, Cozy UI usage, proof path, optional screenshot).
3. Our GitHub Action automatically verifies your repo, license, live URL, and Cozy UI usage, posts the verification report on the issue, and adds the `verified` label when everything passes.

### Option B — Submit directly via Pull Request (fastest merge)

1. Fork this repository and install dependencies (`pnpm install` — activates Husky hooks automatically).
2. Add your entry to `data/projects.json` under `"projects"`:
   ```json
   {
     "slug": "my-cozy-game",
     "name": "My Cozy Game",
     "tagline": "A short, concrete description of what players do.",
     "category": "2d-games",
     "repoUrl": "https://github.com/your-handle/my-cozy-game",
     "liveUrl": "https://my-cozy-game.example.com",
     "license": "MIT",
     "cozyUsage": "npm-package",
     "cozyProofPath": "package.json",
     "previewImage": "https://raw.githubusercontent.com/your-handle/my-cozy-game/main/screenshot.png",
     "author": {
       "name": "Your Name",
       "github": "your-handle"
     },
     "tags": ["rpg", "inventory"]
   }
   ```
3. Regenerate `README.md` and run verification locally:
   ```bash
   pnpm readme:sync
   pnpm verify
   pnpm test
   ```
4. Commit using Conventional Commits (for example `feat(showcase): add My Cozy Game`) — Husky runs `pre-commit`, `commit-msg`, and `pre-push` checks automatically.
5. Open a Pull Request and complete the PR checklist.

## Valid categories

- `3d-spatial` — 3D / VR / AR & Spatial (`@0xtrou/cozy-ui/spatial`, React Three Fiber, WebXR)
- `2d-games` — Playable 2D Games
- `simulations` — Simulations & Dashboards
- `tools-templates` — Starters, Tools & Templates

## Valid `cozyUsage` values

- `npm-package` — uses `@0xtrou/cozy-ui`
- `shadcn-registry` — copies components via `npx shadcn@latest add Cozy-UI-Framework/cozy-ui/...`
- `spatial` — uses `@0xtrou/cozy-ui/spatial` (3D / VR / AR)
- `css-only` — uses `cozy.css` / `cz-*` classes directly
