<h1 align="center">Mao Poetry Room</h1>
<p align="center">A red-and-paper digital reading room for Mao Zedong's poetry with catalog search, matrix view, editorial notes, and CDN audio playback.</p>
<p align="center"><a href="https://mao.hexly.ai">Website</a> · <a href="../README.md">简体中文</a></p>

## What It Does

`Mao Poetry Room` (`shanhe-poetry-room`) is a static poetry reading room built with Vite, native ES modules, and CSS, deployed to Cloudflare Workers ([mao.hexly.ai](https://mao.hexly.ai)) with Cloudflare R2 CDN serving illustrations and audio.

The site uses no runtime UI framework or database. The `audio/` directory holds 96 local MP3 files (1 reference track and 95 synthetic recitations generated with Fish Audio Drama 3, not historical broadcasts), all requiring human listening review. A local commit does not authorize R2 uploads or site deployment.

## Features

- **96 indexed entries**: 39 正编, 24 副编, and 33 补编 entries, preserving three original poem groups, form-specific structural labels, textual notes, context, appreciation, and rhyme highlights where identified.
- **Reading & navigation**: search by title, year, number, or verse; matrix view; horizontal and vertical reading modes; light/dark themes; and `prefers-reduced-motion` support.
- **CDN audio & shortcuts**: play/pause, seeking, speed control, and previous/next poem (without word-level timestamps), plus keyboard shortcuts (`Space`, `←`/`→`, `↑`/`↓`, `/`, `L`, `M`, `T`, `V`, `N`, `Esc`).
- **Health endpoint**: `GET /api/live` serves build-generated JSON with status and package version (`Cache-Control: no-store`).

## Usage

Visit the live site at [mao.hexly.ai](https://mao.hexly.ai).

Preview the built site locally:

```sh
bun install --frozen-lockfile
bun run build            # regenerate assets/poems.js and build .cloudflare/output
bun run preview          # preview Build Output v1 bundle on 127.0.0.1:7065
```

## Development

Requires Bun `1.5.0` and Node.js 22.23+ (`cf` CLI, Vite preview, and Playwright use Node; CI uses Node `26.15.1`). Edit source records in [`data/诗词/index.md`](../data/诗词/index.md), [`data/analysis/`](../data/analysis/), [`data/illustrations.json`](../data/illustrations.json), and [`audio/manifest.json`](../audio/manifest.json)—never edit generated [`assets/poems.js`](../assets/poems.js) directly.

```sh
bun run build:data       # regenerate assets/poems.js
bun run dev              # start local cf dev server (127.0.0.1:7065)
bun run check            # format, lint, and both tsconfig type checks
bun run deploy:check     # Cloudflare CLI prebuilt dry-run without deploying
bun run verify:production # read-only check of live site and CDN byte ranges
```

## Tests

Build `.cloudflare/output` with `bun run build` before running Worker or browser suites. Tests use isolated local CDN fixtures and never publish to R2.

```sh
bun run test             # run data, view-model, player, and deployment tests
bun run test:coverage    # Bun unit tests with coverage/lcov.info
bun run test:worker      # isolated local Worker and HTTP checks
bun run test:browser     # Chromium interaction tests on :4175
bun run test:fullscreen  # desktop fullscreen and vertical layout checks on :4176
```

## Stack

- **Frontend**: native JavaScript (ES Modules), CSS ([`app.js`](../app.js), [`src/view-model.js`](../src/view-model.js), [`src/media.js`](../src/media.js), [`src/player.js`](../src/player.js))
- **Build & data pipeline**: Vite, Bun/Node.js build script ([`scripts/build-data.mjs`](../scripts/build-data.mjs))
- **Hosting & media**: Cloudflare Workers (Cloudflare CLI `cf`), Cloudflare R2 CDN
- **Testing & CI**: Bun (`check` / `lint` / `fmt` / `test`), Playwright, GitHub Actions ([Pipeline](../.github/workflows/pipeline.yml), [Quality Slots](../.github/workflows/quality-slots.yml))

## Documentation

- [Project Contract](../AGENTS.md)
- [Audio Notes](../audio/README.md) · [Textual Collation](../data/诗词/校勘记录.md)
- [Changelog](../CHANGELOG.md) · [Retrospective](../Retrospective.md)
- [Recitation Skill](../.agents/skills/mao-poetry-recitation/SKILL.md)

## License

This repository does not include a root `LICENSE` file. Bundled fonts, reference materials, and audio assets follow their respective source notices.
