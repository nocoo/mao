# Changelog

## v1.5.4

- Retire legacy static `/api/live` artifact and redirect `/api/live` to `/live.json` with HTTP `301` via generated `_redirects`.
- Remove unnecessary passthrough `worker/index.js` entrypoint from `cloudflare.config.ts` so the site deploys as pure Static Assets (0 Worker invocations).
- Update `verify-production.mjs`, Vite middleware tests, Worker HTTP integration tests, and `AGENTS.md` to verify `/live.json` primary liveness and `/api/live` 301 redirect per `system1-live`.

## v1.5.3

- Add static `/live.json` health endpoint (`{"status":"ok","version":"1.5.3"}`) with `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex` headers in generated `_headers` per `system1-live`, while keeping legacy `/api/live` intact under assets-first routing.
- Extend `verify-production.mjs`, Vite middleware tests, and Worker HTTP integration tests to verify `/live.json` payload, headers, and assets-first routing.
- Include recent dependency upgrades (`cf` `1.4.0`, `@cloudflare/vite-plugin` `2.2.3`, `vite` `8.4.5`, `playwright` `1.66.1`).

## v1.5.2

- Migrate toolchain from pnpm and Biome to Bun `1.5.0` (`bunfig.toml`, `bun.lock`), adopting `bun fmt`, `bun lint`, `bun check`, `bun test`, and `.githooks/pre-commit`.
- Bump `nocoo/base-ci` pins to `v2026.29`.

## v1.5.1

- Bump `nocoo/base-ci` pins to `v2026.27` and CI Node.js to `26.15.1` (CVE-2026-143945).

## v1.5.0

- Replace v1 poetry recitations with the Drama 3 v2 batch and supplement the remaining 6 poems, completing audio recordings for all 96 catalog entries.
- Upload all 95 new/updated MP3 recordings to Cloudflare R2 and remove the 89 superseded v1 audio objects.
- Refine the bottom audio player seek track and organic waveform visualization.

## v1.4.1

- Add approved poem-specific woodcut illustrations for records 81–96, completing illustrations for all 96 catalog entries.
- Serve all 96 illustrations through the CDN.

## v1.4.0

- Add approved poem-specific woodcut illustrations for records 41–80, including one image for the grouped 《纪念鲁迅八十寿辰》.
- Serve all 80 completed illustrations through the CDN.

## v1.3.1

- Add approved poem-specific woodcut illustrations for records 21–40, including one image for the grouped 《送瘟神》.
- Serve all 40 completed illustrations through the CDN.

## v1.3.0

- Restore the three original poetry groups as single catalog entries, retaining the individual poems and source annotations.
- Update the catalog to 96 entries and use one illustration for the complete 《十六字令三首》.
- Remove the seven obsolete individual recordings; the three grouped entries await new recordings.

## v1.2.0

- Add poem-specific woodcut illustrations for the first 20 numbered works, including all three parts of record 14.
- Serve illustrations and recordings through Cloudflare R2, preserving byte-range seeking and reducing the site build size.
- Keep illustrations upright, enlarge them on wide screens, and display each poem's title beneath its image.
- Add project skills for illustration production and CDN media uploads. All 97 synthetic recordings still require listening review; three remain unavailable.

## v1.1.0

- Rebuild the reading room around the new poetry design, with catalog, matrix, responsive and vertical reading.
- Add structured presentation for 100 records and source-linked annotations.
- Include 97 synthetic recitations with playback and byte-range seeking; three recordings remain unavailable and all require listening review.
- Add a versioned, uncached `/api/live` endpoint and verify health and audio ranges after deployment.

## v1.0.0

- Introduce the static poetry reading room and its source corpus.
