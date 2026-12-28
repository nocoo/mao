import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "mao",
    compatibilityDate: "2026-09-19",
    workersDev: false,
    previewUrls: false,
    assets: {
      notFoundHandling: "none",
    },
    domains: ["mao.hexly.ai"],
  },
});
