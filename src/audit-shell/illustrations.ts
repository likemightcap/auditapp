// Modeled artwork produced by scripts/illustrations. These show the kind of assembly or equipment,
// never this property's observed condition.
const files = import.meta.glob<string>('../assets/illustrations/*.webp', { eager: true, query: '?url', import: 'default' })

export function illustration(name: string): string {
  const url = files[`../assets/illustrations/${name}.webp`]
  if (!url) throw new Error(`Unknown illustration: ${name}`)
  return url
}

const equipment: Record<string, string> = {
  furnace_ac: 'furnace', furnace_heat_pump: 'furnace', furnace: 'furnace', electric_furnace: 'furnace',
  central_heat_pump: 'heatpump', geothermal: 'heatpump', ductless_heat_pump: 'ductless', ductless_ac: 'ductless',
  packaged_heat_pump: 'packaged', packaged_furnace_ac: 'packaged', packaged_ac: 'packaged', evaporative: 'packaged',
  boiler: 'boiler', hydronic: 'boiler', resistance: 'baseboard', wall_heater: 'baseboard',
  space_heater: 'stove', wood_stove: 'stove', pellet_stove: 'stove', fireplace: 'stove',
  central_ac: 'ac', room_ac: 'roomac', through_wall_ac: 'roomac', portable_ac: 'roomac',
}
const waterHeaters: Record<string, string> = {
  tank: 'tank', tankless: 'tankless', heat_pump: 'hpwh', indirect: 'indirect', combi: 'boiler', boiler_coil: 'boiler', solar_assisted: 'tank',
}
export const equipmentIllustration = (type: string | undefined) => type && equipment[type] ? illustration(`eq-${equipment[type]}`) : null
export const waterHeaterIllustration = (type: string | undefined) => type && waterHeaters[type] ? illustration(`eq-${waterHeaters[type]}`) : null
export const materialSwatch = (code: string | undefined) =>
  code && files[`../assets/illustrations/swatch-${code}.webp`] ? illustration(`swatch-${code}`) : null

/** Lets the service worker keep the artwork for later offline screens. */
export function warmIllustrations() {
  const load = () => { for (const url of Object.values(files)) if (!url.startsWith('data:')) void fetch(url).catch(() => {}) }
  if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 8000 })
  else setTimeout(load, 3000)
}
