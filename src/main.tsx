import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { initPWA } from "./lib/pwa";
import "./styles/index.css";
import App from "./App";
import { SessionProvider } from "./lib/session";
import { ToastProvider } from "./components/ui";

// Offline support: caches the app so the till opens even with no internet.
// New versions wait until it's safe to switch (see lib/pwa.ts).
initPWA();

// Ask the browser not to wipe our offline data when storage is low.
void navigator.storage?.persist?.();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
