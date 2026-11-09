import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { JobLayoutApp } from './layout/JobLayoutApp'
import { parseMapRoute, shouldReloadForServiceWorker } from './layout/navigation'

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const swUrl = "./sw.js";
    navigator.serviceWorker.register(swUrl).then((registration) => {
      registration.update().catch(() => undefined);

      if (registration.waiting) {
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
      }

      registration.addEventListener("updatefound", () => {
        const nextWorker = registration.installing;
        if (!nextWorker) {
          return;
        }

        nextWorker.addEventListener("statechange", () => {
          if (nextWorker.state === "installed" && navigator.serviceWorker.controller) {
            nextWorker.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });

      let refreshed = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshed || !shouldReloadForServiceWorker(window.location.hash)) {
          return;
        }
        refreshed = true;
        window.location.reload();
      });
    }).catch(() => undefined);
  });
}

const mapRoute = parseMapRoute(window.location.hash)
if (mapRoute.mode === 'standalone') {
  window.addEventListener('hashchange', () => {
    if (parseMapRoute(window.location.hash).mode !== 'standalone') window.location.reload()
  })
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {mapRoute.mode === 'standalone' ? <App /> : <JobLayoutApp jobId={mapRoute.mode === 'job' ? mapRoute.jobId : null} />}
  </StrictMode>,
)
