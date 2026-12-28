# Mao Poetry Room

Static red-and-paper Mao Zedong poetry reading room (`shanhe-poetry-room`) built with Vite, ES modules, and CSS, deployed to Cloudflare Workers (`mao.hexly.ai`) with R2 media (`https://m.no.mt`).
Docs: [README](README.md) · [Retrospective](Retrospective.md) · [Pipeline](.github/workflows/pipeline.yml)

## Commands & Pitfalls

- Toolchain: Bun `1.5.0` (`bunfig.toml`, `bun.lock`) for `check`/`lint`/`fmt`/`test`; Node `>=22.23` (`26.15.1` in CI) required by `cf` CLI, Vite preview, and Playwright E2E. Run `bun run check` (`fmt --check` + `lint --max-warnings=0` + `bun check`).
- Dev (Caddy): `bun run build:data && bunx cf dev -- --host 127.0.0.1 --port 4173 --strictPort` (`https://mao.dev.hexly.ai`); reuse running `4173`.
- Cloudflare CLI (`cf@1.0.0`, config in `cloudflare.config.ts`, generated types/output under `.cloudflare/`): `bun run cf:typegen` (`cf workers types`), `bun run build` (`build:data && cf build` -> `.cloudflare/output/v1/workers/default/`), `bun run deploy:check` (`cf deploy --prebuilt --dry-run`).
- Tests: run `bun run build` before `test:worker -- --http-only`, `test:browser`, or `test:fullscreen`; do not run browser suites (`4175`/`4176`) concurrently.

## Invariants

- **Source of truth**: Edit `data/诗词/`, `data/analysis/`, `data/illustrations.json`, and `audio/manifest.json`; never edit generated `assets/poems.js`.
- **Pure static routing**: No Worker entrypoint or `runWorkerFirst` in `cloudflare.config.ts`; `/live.json` is static liveness per `system1-live` and `/api/live` redirects `301` to `/live.json` via `_redirects`. MP3s stay out of `.cloudflare/output/v1/workers/default/assets/` and stream via `https://m.no.mt`.
- **Audio integrity**: Never invent missing audio or treat automated silence/ASR checks as listening approval.
- **Release & media**: Commits never authorize R2 uploads or site deploys (`mao.hexly.ai`); get explicit authorization before uploading or deploying.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml); `quality / Z1: Gate` required on `main`, followed by D1–D5 deploy reusing `B1` `mao-static-site`).

- `L1 Unit`: `bun test --coverage` + `lcov_gate.ts` enforces >=90% aggregate lines/funcs and zero unimported files across `src/*.js` and `scripts/*.mjs` (excluding `src/art.js`). Bun LCOV omits `BRF/BRH`, so branch threshold is not enforced. `L3 Integration`: `N/A` (Worker HTTP runs in `L2 Runtime`).
- `L4 E2E`: Chromium enforced in CI (Safari/Firefox unverified). `bun fmt` ignores `index.html`, `assets/fonts/fonts.css`, docs, configs, data, audio, and generated `assets/poems.js`; `bun lint` omits Biome's `css/*`, `html/*`, and `security/noSecrets` (covered by G1 `gitleaks`).
- Local hooks: `.githooks/pre-commit` (`git config core.hooksPath .githooks`) runs `bun fmt --staged`, `bun lint --staged`, staged-index `bun check` + `bun test`, and `gitleaks`.

## Skills

- `mao-poetry-illustration` ([SKILL.md](.agents/skills/mao-poetry-illustration/SKILL.md)): red woodcut poem illustrations.
- `mao-poetry-recitation` ([SKILL.md](.agents/skills/mao-poetry-recitation/SKILL.md)): Fish Audio recitation synthesis and `audio/manifest.json`.
- `mao-media-cdn` ([SKILL.md](.agents/skills/mao-media-cdn/SKILL.md)): Cloudflare R2 (`mao` / `m.no.mt`) upload and verification.

## Resources & Isolation

| Lane  | Endpoint / State                                                      | Boundary                                                                       |
| ----- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Dev   | `https://mao.dev.hexly.ai` -> `127.0.0.1:4173`                        | Reuse running `4173`; `bun run dev`/`preview` use `7065`                       |
| Tests | Ephemeral Worker; `4175` (`test:browser`), `4176` (`test:fullscreen`) | Built `.cloudflare/output` + mocked CDN; never run browser suites concurrently |
| Prod  | `https://m.no.mt` (R2 `mao`), `https://mao.hexly.ai` (Worker)         | Read-only (`bun run verify:production`) unless authorized                      |
