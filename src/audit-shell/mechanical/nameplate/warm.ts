export const readerMissing = 'The text reader has not been saved for offline use yet. Connect once and try again, or enter the values by hand.'

/** Stores the label reader for offline use once a service worker is there to keep it. */
export function warmNameplateReader() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (!navigator.serviceWorker?.controller || connection?.saveData) return
  // Well after startup, so opening a job never competes with this download.
  setTimeout(() => { void import('./recognize').then(module => module.warmLabelReader()).catch(() => {}) }, 15000)
}
