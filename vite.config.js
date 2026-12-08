import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Served from its own folder on the shared dashboards static website
// (kcrhasystemdashboards can host several dashboards, one folder each), with
// the data under /system-flow/data/ on the same site (see
// .github/workflows/deploy.yml and the notebook's DATA_PREFIX).
export default defineConfig({
  plugins: [react()],
  base: "/system-flow/",
});
