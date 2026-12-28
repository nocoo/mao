import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

test("development liveness follows the current package version and redirects legacy /api/live", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mao-vite-live-"));
  try {
    await copyFile(
      new URL("../vite.config.js", import.meta.url),
      join(directory, "vite.config.mjs"),
    );
    await symlink(
      fileURLToPath(new URL("../node_modules", import.meta.url)),
      join(directory, "node_modules"),
      "dir",
    );
    const manifest = join(directory, "package.json");
    await writeFile(manifest, JSON.stringify({ type: "module", version: "1.2.0" }));
    const config = (await import(pathToFileURL(join(directory, "vite.config.mjs")).href)).default;
    let middleware;
    config.plugins[0].configureServer({
      middlewares: {
        use(handler) {
          middleware = handler;
        },
      },
    });
    const request = (method = "GET", url = "/live.json") => {
      const result = {};
      middleware(
        { url, method },
        {
          writeHead(status, headers) {
            result.status = status;
            result.headers = headers;
            return this;
          },
          end(body) {
            result.body = body;
          },
        },
        () => {
          throw new Error("Liveness middleware skipped the request");
        },
      );
      return result;
    };
    const staticLive = request("GET", "/live.json");
    assert.equal(staticLive.status, 200);
    assert.equal(staticLive.headers["Content-Type"], "application/json; charset=utf-8");
    assert.equal(staticLive.headers["Cache-Control"], "no-store");
    assert.equal(staticLive.headers["X-Robots-Tag"], "noindex");
    assert.deepEqual(JSON.parse(staticLive.body), { status: "ok", version: "1.2.0" });

    const legacyRedirect = request("GET", "/api/live");
    assert.equal(legacyRedirect.status, 301);
    assert.equal(legacyRedirect.headers.Location, "/live.json");

    await writeFile(manifest, JSON.stringify({ type: "module", version: "1.2.1" }));
    assert.deepEqual(JSON.parse(request("GET", "/live.json").body), {
      status: "ok",
      version: "1.2.1",
    });
    assert.equal(request("HEAD", "/live.json").body, undefined);
    assert.equal(request("POST", "/live.json").status, 405);
    await unlink(manifest);
    assert.equal(request("GET", "/live.json").status, 503);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
