import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyDeployment } from "../scripts/verify-production.mjs";
import { audioUrl } from "../src/media.js";

const siteOrigin = "https://mao.hexly.ai";
const cdnOrigin = "https://m.no.mt";
const revision = "a".repeat(40);
const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const recording = JSON.parse(
  readFileSync(new URL("../audio/manifest.json", import.meta.url), "utf8"),
).poems.find((poem) => poem.id === "16");
const audio = readFileSync(
  new URL(`../audio/${encodeURIComponent(recording.file)}`, import.meta.url),
);

function mockResponses({
  deployed = revision,
  metadataStatus = 200,
  homepage = '<title>毛主席诗词</title><script type="module" src="./assets/index.js"></script>',
  homepageStatus = 200,
  assetStatus = 200,
  assetType = "text/javascript",
  assetBody = "ok",
  liveJson = { status: "ok", version },
  liveJsonBody = null,
  liveJsonStatus = 200,
  liveJsonType = "application/json; charset=utf-8",
  liveJsonCache = "no-store",
  liveJsonRobots = "noindex",
  legacyStatus = 301,
  legacyLocation = "/live.json",
  audioStatus = 206,
  audioType = "audio/mpeg",
  audioBytes = audio.subarray(0, 32),
  contentRange = `bytes 0-31/${audio.length}`,
} = {}) {
  const requests = [];
  const fetcher = async (url, options) => {
    const parsed = new URL(url);
    requests.push({ url: parsed.href, options });
    if (parsed.origin === cdnOrigin) {
      assert.equal(parsed.href, audioUrl(recording.id, recording.sha256));
      assert.equal(options.headers.range, "bytes=0-31");
      return new Response(audioBytes, {
        status: audioStatus,
        headers: { "Content-Range": contentRange, "Content-Type": audioType },
      });
    }

    assert.equal(parsed.origin, siteOrigin);
    if (parsed.pathname === "/build-info.json")
      return new Response(JSON.stringify({ revision: deployed }), { status: metadataStatus });
    if (parsed.pathname === "/") return new Response(homepage, { status: homepageStatus });
    if (parsed.pathname === "/assets/index.js")
      return new Response(assetBody, {
        status: assetStatus,
        headers: { "Content-Type": assetType },
      });
    if (parsed.pathname === "/live.json")
      return new Response(liveJsonBody ?? JSON.stringify(liveJson), {
        status: liveJsonStatus,
        headers: {
          "Content-Type": liveJsonType,
          "Cache-Control": liveJsonCache,
          ...(liveJsonRobots ? { "X-Robots-Tag": liveJsonRobots } : {}),
        },
      });
    if (parsed.pathname === "/api/live")
      return new Response(null, {
        status: legacyStatus,
        headers: legacyLocation ? { Location: legacyLocation } : {},
      });
    if (parsed.pathname.startsWith("/audio/"))
      throw new Error("Audio verification must not use the site origin");
    return new Response("missing", { status: 404 });
  };
  return { fetcher, requests };
}

test("验证线上首页、同源 JS、精确构建提交、健康与 301 重定向和 CDN 音频字节范围", async () => {
  const { fetcher, requests } = mockResponses();
  assert.deepEqual(await verifyDeployment(siteOrigin, revision, fetcher), { revision });
  assert.equal(requests.length, 6);
  assert.match(requests[0].url, new RegExp(`revision=${revision}`));
  assert.equal(requests[2].url, `${siteOrigin}/assets/index.js`);
  assert.equal(requests[2].options.redirect, "manual");
  assert.equal(requests[3].url, `${siteOrigin}/live.json`);
  assert.equal(requests[3].options.redirect, "manual");
  assert.equal(requests[4].url, `${siteOrigin}/api/live`);
  assert.equal(requests[4].options.redirect, "manual");
  assert.equal(requests[5].url, audioUrl(recording.id, recording.sha256));
  assert.equal(new URL(requests[5].url).origin, cdnOrigin);
  assert.equal(requests[5].options.headers.range, "bytes=0-31");
});

test("拒绝错误提交、损坏首页、外部脚本和不可用资源", async () => {
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ deployed: "b".repeat(40) }).fetcher),
    /revision/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ metadataStatus: 302 }).fetcher),
    /metadata returned HTTP 302/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ homepageStatus: 302 }).fetcher),
    /Homepage returned HTTP 302/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ homepage: "<title>other</title>" }).fetcher,
    ),
    /title/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({
        homepage: '<title>毛主席诗词</title><script src="https://evil.example/asset.js"></script>',
      }).fetcher,
    ),
    /outside/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ assetStatus: 404 }).fetcher),
    /404/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ assetStatus: 302 }).fetcher),
    /302/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ assetType: "text/html" }).fetcher),
    /invalid MIME/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ assetBody: "" }).fetcher),
    /empty/,
  );
  await assert.rejects(verifyDeployment(siteOrigin, "main", mockResponses().fetcher), /full SHA/);
});

test("拒绝 /live.json 契约异常及旧 /api/live 非 301 重定向", async () => {
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ liveJsonStatus: 302 }).fetcher),
    /Static \/live\.json returned HTTP 302/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ liveJsonType: "application/json" }).fetcher,
    ),
    /charset=utf-8/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ liveJsonCache: "no-cache" }).fetcher),
    /Static \/live\.json must not be cached/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ liveJsonRobots: "" }).fetcher),
    /noindex/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ liveJsonBody: " ".repeat(4097) }).fetcher,
    ),
    /4096 bytes/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ liveJson: { status: "ok", version, extra: true } }).fetcher,
    ),
    /Static \/live\.json status or version/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ legacyStatus: 200 }).fetcher),
    /Legacy \/api\/live returned HTTP 200/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ legacyLocation: "/index.html" }).fetcher,
    ),
    /must redirect to \/live\.json/,
  );
});

test("拒绝 CDN 音频缺失、忽略 Range、范围头错误和字节不符", async () => {
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ audioStatus: 404 }).fetcher),
    /Audio range returned HTTP 404/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ audioStatus: 200 }).fetcher),
    /Audio range returned HTTP 200/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ audioType: "text/html" }).fetcher),
    /Audio range has an invalid MIME/,
  );
  await assert.rejects(
    verifyDeployment(
      siteOrigin,
      revision,
      mockResponses({ contentRange: "bytes 1-32/999" }).fetcher,
    ),
    /Audio range headers/,
  );
  await assert.rejects(
    verifyDeployment(siteOrigin, revision, mockResponses({ audioBytes: Buffer.alloc(32) }).fetcher),
    /audio bytes/,
  );
});
