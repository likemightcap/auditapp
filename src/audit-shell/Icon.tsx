export type IconName = 'home' | 'recent' | 'plus' | 'dashboard' | 'job' | 'building'
  | 'envelope' | 'hvac-dhw' | 'testing' | 'layout' | 'review' | 'arrow' | 'external' | 'menu' | 'collapse' | 'expand'
  | 'users' | 'household' | 'badge' | 'receipt' | 'message' | 'notebook' | 'previous' | 'next'
  | 'camera' | 'gallery' | 'settings' | 'storage' | 'check' | 'attention' | 'location' | 'close' | 'water-heater' | 'scan' | 'maximize' | 'cube'

const paths: Record<IconName, string> = {
  home: 'M3 10 12 3l9 7M5 9v12h14V9M9 21v-8h6v8',
  recent: 'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16M8 15h3m-3 3h7',
  plus: 'M12 5v14M5 12h14',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  job: 'M9 5V3h6v2M8 5H5v16h14V5h-3M8 5h8v4H8zM8 13h8m-8 4h5',
  building: 'M5 21V3h14v18M3 21h18M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-5h4v5',
  envelope: 'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  'hvac-dhw': 'M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 10C4 3 13 0 15 5c1 2-1 4-2 5M14 11c7-7 10 2 5 4-2 1-4-1-5-2M13 14c7 7-2 10-4 5-1-2 1-4 2-5M10 13C3 20 0 11 5 9c2-1 4 1 5 2',
  testing: 'M9 3h6m-5 0v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M7 15h10',
  layout: 'M3 3h18v18H3zM3 11h8V3m0 8v10m0-5h10M16 3v5',
  cube: 'M12 2 2.8 7v10l9.2 5 9.2-5V7z M2.8 7l9.2 5 9.2-5 M12 12v10',
  scan: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m3-4h12M8 8h8m-8 8h8',
  maximize: 'M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6',
  review: 'M14 3H5v18h14V8zM14 3v5h5M8 14l3 3 5-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  external: 'M14 3h7v7m0-7L10 14M10 3H3v18h18v-7',
  menu: 'M4 6h16M4 12h16M4 18h16',
  collapse: 'M3 4h18v16H3zM9 4v16m7-12-4 4 4 4',
  expand: 'M3 4h18v16H3zM9 4v16m4-12 4 4-4 4',
  users: 'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5 21v-3a7 5 0 0 1 14 0v3M19 4a3 3 0 0 1 0 6m1 4q3 1 3 5M5 4a3 3 0 0 0 0 6m-1 4q-3 1-3 5',
  household: 'M3 10 12 3l9 7M5 9v12h14V9M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M8 21v-3a4 3 0 0 1 8 0v3',
  badge: 'M5 3h14v14l-7 4-7-4zM8 8h8m-8 4h5',
  receipt: 'M5 3l2 1 2-1 3 1 3-1 2 1 2-1v18l-2-1-2 1-3-1-3 1-2-1-2 1zM8 8h8m-8 4h8m-8 4h5',
  message: 'M3 4h18v13H9l-6 4zM7 8h10m-10 4h7',
  notebook: 'M6 3h14v18H6zM3 6h5m-5 6h5m-5 6h5M11 7h5m-5 4h5m-5 4h3',
  previous: 'm14 6-6 6 6 6',
  next: 'm10 6 6 6-6 6',
  camera: 'M3 6h5l2-3h4l2 3h5v15H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  gallery: 'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
  settings: 'm9 3-1 3-3 1-2 4 2 2v3l4 3 3-1 3 1 4-3v-3l2-2-2-4-3-1-1-3zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  storage: 'M3 6c0-4 18-4 18 0s-18 4-18 0v12c0 4 18 4 18 0V6M3 12c0 4 18 4 18 0',
  check: 'm5 12 4 4L19 6',
  attention: 'm12 3 10 18H2zM12 9v5m0 3v1',
  location: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  close: 'm6 6 12 12M6 18 18 6',
  'water-heater': 'M6 5c0-3 12-3 12 0v14c0 3-12 3-12 0zM6 5c0 3 12 3 12 0M9 22v1m6-1v1M12 10v5',
}

export function Icon({ name }: { name: IconName }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={paths[name]} />
  </svg>
}
