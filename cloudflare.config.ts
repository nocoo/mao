import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "mao",
    compatibilityDate: "2026-09-19",
    entrypoint: "worker/index.js",
    workersDev: false,
    previewUrls: false,
    assets: {
      notFoundHandling: "none",
    },
    domains: ["mao.hexly.ai"],
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
