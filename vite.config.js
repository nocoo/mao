import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

const live = () =>
  `${JSON.stringify({ status: "ok", version: JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version })}\n`;

function liveMiddleware(server) {
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/api/live") {
      response.writeHead(301, { Location: "/live.json" }).end();
      return;
    }
    if (pathname !== "/live.json") return next();
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, { Allow: "GET, HEAD", "Cache-Control": "no-store" }).end();
      return;
    }
    let body;
    try {
      body = live();
    } catch {
      response.writeHead(503, { "Cache-Control": "no-store" }).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Content-Length": Buffer.byteLength(body),
    });
    response.end(request.method === "HEAD" ? undefined : body);
  });
}

export default defineConfig({
  base: "./",
  server: { allowedHosts: ["mao.dev.hexly.ai"] },
  preview: { allowedHosts: ["mao.dev.hexly.ai"] },
  plugins: [
    {
      name: "include-original-documents",
      configureServer: (server) => liveMiddleware(server),
      // The source-document links should work on the deployed static site, too.
      async closeBundle() {
        if (this.environment?.name !== "client") return;
        const outDir = resolve(this.environment.config.root, this.environment.config.build.outDir);
        await cp(join(rootDir, "data"), join(outDir, "data"), { recursive: true });
        for (const name of ["OFL-Noto-Serif-SC.txt", "OFL-Ma-Shan-Zheng.txt"]) {
          await cp(join(rootDir, "assets", "fonts", name), join(outDir, "assets", name));
        }
        let revision = "unknown";
        try {
          revision = execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
            cwd: rootDir,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          }).trim();
        } catch {
          /* Building from a source archive without Git is still supported. */
        }
        await writeFile(join(outDir, "build-info.json"), `${JSON.stringify({ revision })}\n`);
        await writeFile(join(outDir, "live.json"), live());
        await writeFile(
          join(outDir, "_headers"),
          [
            "/live.json",
            "  Content-Type: application/json; charset=utf-8",
            "  Cache-Control: no-store",
            "  X-Robots-Tag: noindex",
            "",
          ].join("\n"),
        );
        await writeFile(join(outDir, "_redirects"), "/api/live /live.json 301\n");
      },
    },
    cloudflare(),
  ],
});
