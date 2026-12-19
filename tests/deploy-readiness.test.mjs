import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const workflowDir = new URL("../.github/workflows/", import.meta.url);
const pipeline = readFileSync(new URL("pipeline.yml", workflowDir), "utf8");

test("unified pipeline.yml replaces ci.yml and release.yml", () => {
  assert.equal(existsSync(new URL("ci.yml", workflowDir)), false);
  assert.equal(existsSync(new URL("release.yml", workflowDir)), false);
  assert.match(pipeline, /^name:\s*Pipeline$/m);
  assert.doesNotMatch(pipeline, /\btags:/);
  assert.match(pipeline, /uses:\s*\.\/\.github\/workflows\/quality-slots\.yml/);
});

test("deploy job reuses B1 artifact and pins base-ci v2026.28 with cf 1.0.0", () => {
  assert.match(
    pipeline,
    /nocoo\/base-ci\/\.github\/workflows\/deploy-worker\.yml@75d55d94f2e58d570dac29bcda444b4ffa7b6efd/,
  );
  assert.match(pipeline, /package-manager:\s*bun/);
  assert.match(pipeline, /runtime-version:\s*["']1\.5\.0["']/);
  assert.match(pipeline, /deploy-cli:\s*cf/);
  assert.match(pipeline, /cf-version:\s*["']1\.0\.0["']/);
  assert.doesNotMatch(pipeline, /^\s+auto-rollback:/m);
  assert.doesNotMatch(pipeline, /^\s+wrangler-/m);
  assert.match(pipeline, /artifact-name:\s*mao-static-site/);
  assert.match(pipeline, /artifact-path:\s*\.cloudflare\/output/);
  assert.doesNotMatch(pipeline, /^\s+build-command:/m);
  assert.match(pipeline, /verify-command:\s*bun run verify:production/);
  assert.match(pipeline, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/);
});
