import react from "@vitejs/plugin-react";
import federation from "@originjs/vite-plugin-federation";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: "com_nkmakes_initiatives",
      filename: "remoteEntry.js",
      exposes: {
        "./InitiativesPage": "./src/InitiativesPage.tsx",
        "./InitiativeDashboard": "./src/InitiativeDashboard.tsx",
        "./InitiativeGantt": "./src/InitiativeGantt.tsx"
      },
      shared: { react: { requiredVersion: "^19.0.0" }, "react-dom": { requiredVersion: "^19.0.0" } }
    })
  ],
  build: { target: "esnext", cssCodeSplit: false }
});
