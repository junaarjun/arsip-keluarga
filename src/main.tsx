import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "./index.css";
import App from "./App";
import { ArsipDataProvider } from "./data";

// registerType: "prompt" (vite.config) — versi baru ditawarkan, tidak
// menimpa sesi yang sedang membuka app.
registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ArsipDataProvider>
      <App />
    </ArsipDataProvider>
  </StrictMode>,
);
