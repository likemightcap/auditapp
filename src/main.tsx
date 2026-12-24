import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { JobLayoutApp } from './layout/JobLayoutApp'
import { parseMapRoute, shouldReloadForServiceWorker } from './layout/navigation'
import { startPreviewFrame } from './layout-export/previewFrame'

const floorPreview = window.parent !== window && new URLSearchParams(window.location.search).has('floor-preview')
if (!floorPreview && import.meta.env.PROD && "serviceWorker" in navigator) {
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

const root = document.getElementById('root')!
if (floorPreview) {
  startPreviewFrame(root)
} else {
  const mapRoute = parseMapRoute(window.location.hash)
  if (mapRoute.mode === 'standalone') {
    window.addEventListener('hashchange', () => {
      if (parseMapRoute(window.location.hash).mode !== 'standalone') window.location.reload()
    })
  }
  createRoot(root).render(
    <StrictMode>
      {mapRoute.mode === 'standalone' ? <App /> : <JobLayoutApp jobId={mapRoute.mode === 'job' ? mapRoute.jobId : null} />}
    </StrictMode>,
  )
}
