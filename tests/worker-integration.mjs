import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdtemp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { mockCdn } from "./cdn-fixtures.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workerOutput = join(root, ".cloudflare", "output", "v1", "workers", "default");
const assetsDir = join(workerOutput, "assets");
const requestTimeoutMs = 15_000;
const startupTimeoutMs = 30_000;
const totalTimeoutMs = 120_000;
const httpOnly = process.argv.slice(2).includes("--http-only");

function fail(label, message) {
  throw new Error(`${label}: ${message}`);
}

function expect(condition, label, message) {
  if (!condition) fail(label, message);
}

function responseDescription(response) {
  return `status=${response.status}, content-type=${response.headers.get("content-type") ?? "<missing>"}, location=${response.headers.get("location") ?? "<none>"}`;
}

function compareBody(actual, expected, label) {
  expect(
    actual.length === expected.length,
    label,
    `expected ${expected.length} bytes, got ${actual.length}`,
  );
  if (actual.equals(expected)) return;
  const length = Math.min(actual.length, expected.length);
  let offset = 0;
  while (offset < length && actual[offset] === expected[offset]) offset += 1;
  fail(label, `body differs from local file at byte ${offset}`);
}

function encodedPath(relativePath) {
  return `/${relativePath.split("/").map(encodeURIComponent).join("/")}`;
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function walk(directory, base = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const localPath = join(directory, entry.name);
    const relativePath = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await walk(localPath, relativePath)));
    else if (entry.isFile())
      files.push({ localPath, relativePath, size: (await stat(localPath)).size });
  }
  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolvePort, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, resolvePort);
  });
  const address = server.address();
  await new Promise((closePort, reject) =>
    server.close((error) => (error ? reject(error) : closePort())),
  );
  if (!address || typeof address === "string")
    fail("port allocation", "did not receive an IPv4 port");
  return address.port;
}

function abortError(signal) {
  return signal.reason instanceof Error
    ? signal.reason
    : new Error(String(signal.reason ?? "operation aborted"));
}

async function abortableDelay(milliseconds, signal) {
  if (signal.aborted) throw abortError(signal);
  await new Promise((resolveDelay, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolveDelay();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function request(origin, path, signal, options = {}) {
  try {
    return await fetch(new URL(path, origin), {
      redirect: "manual",
      ...options,
      signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
    });
  } catch (error) {
    throw new Error(
      `${options.method ?? "GET"} ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

async function waitUntilReady(child, origin, signal) {
  const deadline = Date.now() + startupTimeoutMs;
  let lastFailure = "no response yet";
  while (Date.now() < deadline) {
    if (signal.aborted) throw abortError(signal);
    if (child.spawnError) throw child.spawnError;
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(
        "worker preview startup",
        `local server exited before becoming ready (exit=${child.exitCode ?? "null"}, signal=${child.signalCode ?? "null"}; child output suppressed)`,
      );
    }
    try {
      const response = await request(origin, "/", signal);
      if (response.status === 200) return;
      lastFailure = responseDescription(response);
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }
    await abortableDelay(100, signal);
  }
  fail(
    "worker preview startup",
    `server did not become ready within ${startupTimeoutMs}ms (${lastFailure})`,
  );
}

async function waitForExit(child, milliseconds) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolveExit(false);
    }, milliseconds);
    const onExit = () => {
      clearTimeout(timer);
      resolveExit(true);
    };
    child.once("exit", onExit);
    if (child.exitCode !== null || child.signalCode !== null) onExit();
  });
}

async function stopProcess(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const signalGroup = (signal) => {
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
      return true;
    } catch {
      return false;
    }
  };

  signalGroup("SIGTERM");
  if (await waitForExit(child, 3_000)) return;
  signalGroup("SIGKILL");
  expect(
    await waitForExit(child, 3_000),
    "worker preview cleanup",
    "local worker preview process group did not terminate after SIGKILL",
  );
}

async function preflight() {
  expect(
    await exists(join(workerOutput, "worker.config.json")),
    "preflight",
    ".cloudflare/output/v1/workers/default/worker.config.json is missing; build it before running this script",
  );
  expect(
    await exists(assetsDir),
    "preflight",
    ".cloudflare/output/v1/workers/default/assets/ is missing; build it before running this script",
  );
  expect(await exists(join(root, "worker", "index.js")), "preflight", "worker/index.js is missing");
  expect(
    await exists(join(root, "cloudflare.config.ts")),
    "preflight",
    "cloudflare.config.ts is missing",
  );

  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const cfPackagePath = join(root, "node_modules", "cf", "package.json");
  expect(
    await exists(cfPackagePath),
    "preflight",
    "local cf CLI dependency is missing; install dependencies first",
  );
  const cfPackage = JSON.parse(await readFile(cfPackagePath, "utf8"));
  expect(
    packageJson.devDependencies?.cf === cfPackage.version,
    "preflight",
    `expected installed cf ${packageJson.devDependencies?.cf ?? "<missing from package.json>"}, got ${cfPackage.version}`,
  );

  return { packageVersion: packageJson.version, cfVersion: cfPackage.version };
}

async function verifyApi(origin, packageVersion, signal) {
  const response = await request(origin, "/api/live", signal);
  expect(
    response.status === 200,
    "GET /api/live",
    `expected 200, got ${responseDescription(response)}`,
  );
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  expect(
    contentType.includes("application/json"),
    "GET /api/live",
    `expected application/json, got ${contentType || "<missing>"}`,
  );
  const cacheControl = response.headers.get("cache-control") ?? "";
  expect(
    cacheControl
      .toLowerCase()
      .split(",")
      .some((value) => value.trim() === "no-store"),
    "GET /api/live",
    `expected Cache-Control: no-store, got ${cacheControl || "<missing>"}`,
  );

  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    fail("GET /api/live", "expected JSON body; response is not valid JSON");
  }
  expect(
    body?.status === "ok",
    "GET /api/live",
    `expected body.status to equal "ok", got ${JSON.stringify(body?.status)}`,
  );
  expect(
    body?.version === packageVersion,
    "GET /api/live",
    `expected body.version to strictly equal package.json version ${JSON.stringify(packageVersion)}, got ${JSON.stringify(body?.version)}`,
  );

  const liveJsonResponse = await request(origin, "/live.json", signal);
  expect(
    liveJsonResponse.status === 200,
    "GET /live.json",
    `expected 200, got ${responseDescription(liveJsonResponse)}`,
  );
  const liveJsonType = (liveJsonResponse.headers.get("content-type") ?? "").trim();
  expect(
    /^application\/json\s*;\s*charset=utf-8$/i.test(liveJsonType),
    "GET /live.json",
    `expected application/json; charset=utf-8, got ${liveJsonType || "<missing>"}`,
  );
  const liveJsonCache = liveJsonResponse.headers.get("cache-control") ?? "";
  expect(
    liveJsonCache
      .toLowerCase()
      .split(",")
      .some((value) => value.trim() === "no-store"),
    "GET /live.json",
    `expected Cache-Control: no-store, got ${liveJsonCache || "<missing>"}`,
  );
  const liveJsonRobots = liveJsonResponse.headers.get("x-robots-tag") ?? "";
  expect(
    liveJsonRobots
      .toLowerCase()
      .split(",")
      .some((value) => value.trim() === "noindex"),
    "GET /live.json",
    `expected X-Robots-Tag: noindex, got ${liveJsonRobots || "<missing>"}`,
  );
  const liveJsonText = await liveJsonResponse.text();
  expect(
    Buffer.byteLength(liveJsonText, "utf8") <= 4096,
    "GET /live.json",
    `expected <= 4096 bytes, got ${Buffer.byteLength(liveJsonText, "utf8")}`,
  );
  let liveJsonBody;
  try {
    liveJsonBody = JSON.parse(liveJsonText);
  } catch {
    fail("GET /live.json", "expected JSON body; response is not valid JSON");
  }
  expect(
    Object.keys(liveJsonBody ?? {}).length === 2 &&
      liveJsonBody?.status === "ok" &&
      liveJsonBody?.version === packageVersion,
    "GET /live.json",
    `expected exact {status:"ok",version:${JSON.stringify(packageVersion)}}, got ${liveJsonText}`,
  );
}

async function verifyPageAndStatic(origin, files, signal) {
  const mp3Files = files.filter((file) => file.relativePath.toLowerCase().endsWith(".mp3"));
  expect(
    mp3Files.length === 0,
    "assets MP3 inventory",
    `expected no MP3 files in built assets, found ${mp3Files.map((file) => relative(root, file.localPath)).join(", ")}`,
  );

  const indexPath = join(assetsDir, "index.html");
  expect(
    await exists(indexPath),
    "homepage",
    ".cloudflare/output/v1/workers/default/assets/index.html is missing",
  );
  const index = await readFile(indexPath);
  const page = await request(origin, "/", signal);
  expect(page.status === 200, "GET /", `expected 200, got ${responseDescription(page)}`);
  expect(
    (page.headers.get("content-type") ?? "").toLowerCase().includes("text/html"),
    "GET /",
    `expected text/html, got ${page.headers.get("content-type") ?? "<missing>"}`,
  );
  compareBody(Buffer.from(await page.arrayBuffer()), index, "GET /");

  const staticFiles = files.filter(
    (file) =>
      file.relativePath !== "index.html" &&
      ![".gitkeep", "_headers", "_redirects", "_routes.json"].includes(file.relativePath),
  );
  for (const file of staticFiles) {
    const path = encodedPath(file.relativePath);
    const response = await request(origin, path, signal);
    expect(
      response.status === 200,
      `GET ${path}`,
      `expected 200, got ${responseDescription(response)}`,
    );
    compareBody(
      Buffer.from(await response.arrayBuffer()),
      await readFile(file.localPath),
      `GET ${path}`,
    );
  }

  const missingAudio = `/audio/__worker_integration_missing_${process.pid}.mp3`;
  const missing = await request(origin, missingAudio, signal);
  expect(
    missing.status === 404,
    `GET ${missingAudio}`,
    `expected 404 because audio is CDN-only, got ${responseDescription(missing)}`,
  );
  return staticFiles.length;
}

async function verifySourceAudio() {
  const manifest = JSON.parse(await readFile(join(root, "audio", "manifest.json"), "utf8"));
  const recordings = manifest.poems.filter((poem) => poem.status !== "failed" && poem.file);
  expect(
    recordings.length === manifest.summary.generated,
    "source MP3 inventory",
    `expected ${manifest.summary.generated} generated recordings, got ${recordings.length}`,
  );
  expect(
    new Set(recordings.map((recording) => recording.file)).size === recordings.length,
    "source MP3 inventory",
    "manifest contains duplicate audio filenames",
  );

  const files = (await readdir(join(root, "audio"), { withFileTypes: true })).filter(
    (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".mp3"),
  );
  const actual = new Map(files.map((file) => [file.name, join(root, "audio", file.name)]));
  expect(
    actual.size === recordings.length,
    "source MP3 inventory",
    `expected ${recordings.length} MP3 files, got ${actual.size}`,
  );

  for (const recording of recordings) {
    const localPath = actual.get(recording.file);
    expect(Boolean(localPath), "source MP3 inventory", `missing recording ${recording.file}`);
    const bytes = await readFile(localPath);
    expect(
      bytes.length === recording.bytes,
      "source MP3 inventory",
      `byte size mismatch for ${recording.file}`,
    );
    expect(
      createHash("sha256").update(bytes).digest("hex") === recording.sha256,
      "source MP3 inventory",
      `checksum mismatch for ${recording.file}`,
    );
    const signatureIsMp3 =
      bytes.subarray(0, 3).toString("ascii") === "ID3" ||
      (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    expect(
      signatureIsMp3,
      "MP3 fixture",
      `${relative(root, localPath)} does not have an ID3 or MPEG audio signature`,
    );
  }
  return recordings.length;
}

async function verifyBrowser(origin) {
  const chrome =
    process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await chromium.launch((await exists(chrome)) ? { executablePath: chrome } : {});
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(15_000);
    const errors = [];
    const rangedResponses = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      const url = new URL(response.url());
      const range = response.request().headers().range;
      if (url.origin === "https://m.no.mt" && url.pathname.startsWith("/audio/") && range) {
        rangedResponses.push({
          status: response.status(),
          range,
          contentRange: response.headers()["content-range"],
        });
      }
    });
    await mockCdn(page);
    await page.goto(`${origin}/#poem=16`, { waitUntil: "networkidle", timeout: 15_000 });
    await page.locator("#aPlay").click();
    await page.waitForFunction(() => document.querySelector("#audio").currentTime > 0);
    await page.locator("#seek").fill("650");
    await page.waitForFunction(() => {
      const audio = document.querySelector("#audio");
      return (
        Number.isFinite(audio.duration) && !audio.seeking && audio.currentTime > audio.duration / 2
      );
    });
    const position = await page.locator("#audio").evaluate((audio) => audio.currentTime);
    await page.waitForFunction(
      (previous) => document.querySelector("#audio").currentTime > previous + 0.2,
      position,
    );
    expect(
      rangedResponses.length > 0,
      "browser playback",
      "no CDN audio byte-range response was recorded",
    );
    expect(
      rangedResponses.some(
        (response) =>
          response.status === 206 && /^bytes \d+-\d+\/\d+$/.test(response.contentRange ?? ""),
      ),
      "browser playback",
      `no valid 206 ranged response recorded: ${JSON.stringify(rangedResponses)}`,
    );
    expect(!errors.length, "browser playback", `runtime errors: ${errors.join("; ")}`);
  } finally {
    await browser.close();
  }
}

async function startPreviewServer(temporaryDirectory, port, cfVersion) {
  const isolatedHome = join(temporaryDirectory, "home");
  const environment = {
    PATH: process.env.PATH ?? "",
    HOME: isolatedHome,
    TMPDIR: join(temporaryDirectory, "tmp"),
    XDG_CONFIG_HOME: join(temporaryDirectory, "config"),
    CI: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CLOUDFLARE_TELEMETRY_DISABLED: "1",
  };
  await Promise.all([
    mkdir(environment.HOME, { recursive: true }),
    mkdir(environment.TMPDIR, { recursive: true }),
    mkdir(environment.XDG_CONFIG_HOME, { recursive: true }),
  ]);

  const cli = join(root, "node_modules", "vite", "bin", "vite.js");
  const child = spawn(
    process.execPath,
    [cli, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: root,
      detached: process.platform !== "win32",
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  child.stdout.resume();
  child.stderr.resume();
  child.stdout.on("error", () => {});
  child.stderr.on("error", () => {});
  child.once("error", (error) => {
    child.spawnError = new Error(
      `failed to start local Worker preview (cf ${cfVersion}): ${error.message}`,
    );
  });
  return child;
}

async function main() {
  let child;
  let temporaryDirectory;
  const abort = new AbortController();
  const timer = setTimeout(
    () => abort.abort(new Error(`integration test exceeded ${totalTimeoutMs}ms`)),
    totalTimeoutMs,
  );
  const signalHandlers = new Map([
    ["SIGINT", () => abort.abort(new Error("integration test interrupted by SIGINT"))],
    ["SIGTERM", () => abort.abort(new Error("integration test interrupted by SIGTERM"))],
  ]);
  for (const [name, handler] of signalHandlers) process.once(name, handler);

  try {
    const { packageVersion, cfVersion } = await preflight();
    const audioCount = await verifySourceAudio();
    temporaryDirectory = await mkdtemp(join(tmpdir(), "mao-worker-integration-"));
    const port = await availablePort();
    const origin = `http://127.0.0.1:${port}`;

    child = await startPreviewServer(temporaryDirectory, port, cfVersion);
    await waitUntilReady(child, origin, abort.signal);
    if (child.spawnError) throw child.spawnError;

    await verifyApi(origin, packageVersion, abort.signal);
    const files = await walk(assetsDir);
    const staticCount = await verifyPageAndStatic(origin, files, abort.signal);
    if (!httpOnly) await verifyBrowser(origin);
    console.log(
      `Worker integration passed with cf ${cfVersion}: /api/live, homepage, ${staticCount} static artifacts, ${audioCount} verified source MP3 files, no built asset MP3 files${httpOnly ? "" : ", and CDN-mocked browser playback/seek"}.`,
    );
  } finally {
    clearTimeout(timer);
    for (const [name, handler] of signalHandlers) process.removeListener(name, handler);
    await stopProcess(child);
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(
    `Worker integration failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
