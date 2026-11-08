export type IconName = 'home' | 'recent' | 'plus' | 'dashboard' | 'job' | 'building'
  | 'envelope' | 'hvac-dhw' | 'testing' | 'layout' | 'review' | 'arrow' | 'external' | 'menu' | 'collapse' | 'expand'
  | 'users' | 'household' | 'badge' | 'receipt' | 'message' | 'notebook' | 'previous' | 'next'

const paths: Record<IconName, string> = {
  home: 'M3 10 12 3l9 7M5 9v12h14V9M9 21v-8h6v8',
  recent: 'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16M8 15h3m-3 3h7',
  plus: 'M12 5v14M5 12h14',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  job: 'M9 5V3h6v2M8 5H5v16h14V5h-3M8 5h8v4H8zM8 13h8m-8 4h5',
  building: 'M5 21V3h14v18M3 21h18M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-5h4v5',
  envelope: 'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  'hvac-dhw': 'M12 3v18M4 7l16 10M4 17 20 7M9 5l3 3 3-3M9 19l3-3 3 3',
  testing: 'M9 3h6m-5 0v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M7 15h10',
  layout: 'M3 3h18v18H3zM3 11h8V3m0 8v10m0-5h10M16 3v5',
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
}

export function Icon({ name }: { name: IconName }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={paths[name]} />
  </svg>
}
