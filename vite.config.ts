import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900, // main chunk holds three.js core (~380 kB min); the WebGPU build is a separate, lazily loaded chunk
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\/](react|react-dom|scheduler)[\/]/ },
            // three.js core + addons + BVH change only on dependency upgrades; keeping them out of the app chunk lets
            // them stay cached (browser and CDN) across deploys. three.webgpu / three.tsl stay lazy, separate chunks.
            { name: "three", test: /node_modules[\/](three[\/](build[\/]three\.(core|module)\.js|examples[\/])|three-mesh-bvh[\/])/ },
          ],
        },
      },
    },
  },
  worker: { format: "es" },
});
