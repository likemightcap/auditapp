import type { PDFImage } from 'pdf-lib'
import type { ReportData, ReportGroup } from '../reportData.ts'
import { card, chips, custom, facts, list, paragraphs, stack, stat, type Body, type Fact } from './cards.ts'
import { group, measureText, money, units } from './data.ts'
import { Flow, MARGIN } from './flow.ts'
import { Canvas, PAGE, shade, tint } from './kit.ts'
import {
  achBands, achRating, ageTone, airTightness, envelopeMix, safetyFindings, unzonedEquipment, utilitySeries, zoneViews,
  type EquipmentView, type FuelSeries, type ReportContext, type Slice,
} from './metrics.ts'
import { faint, ink, line, muted, navy, sections, slate } from './theme.ts'

export interface EmbeddedImage { label: string; caption?: string; image: PDFImage }
export interface ReportAssets { hero?: PDFImage; logo?: PDFImage; floors: EmbeddedImage[]; photos: EmbeddedImage[]; generatedAt: string }

const accentOf = (key: keyof typeof sections) => sections[key].accent
const toFacts = (g: ReportGroup): Fact[] => g.lines.map(item => ({ label: item.label, value: item.text }))
const find = (data: ReportData, pattern: RegExp) => data.groups.find(item => pattern.test(item.title))

// Every nested record becomes its own card so unknown data is never dropped; short records pack three to a row.
function recordCards(g: ReportGroup, accent: string, wide = 6, prefix = ''): ReturnType<typeof card>[] {
  const title = prefix ? `${prefix} · ${g.title}` : g.title
  const span = g.lines.length <= 3 ? 4 : wide
  const own = g.lines.length ? [card({ title, accent, span }, facts(toFacts(g), { columns: span === 4 ? 1 : undefined }))] : []
  return [...own, ...g.children.flatMap(child => recordCards(child, accent, wide, g.lines.length ? title : prefix))]
}
// A section group's own title is already the page heading, so only its records are carded.
const sectionCards = (g: ReportGroup, accent: string, wide = 6) =>
  [...(g.lines.length ? recordCards({ ...g, children: [] }, accent, wide) : []), ...g.children.flatMap(child => recordCards(child, accent, wide))]

function donutBody(segments: readonly { label: string; value: number; color: string; text: string }[], center: string, sub: string): Body {
  return custom(112, (c, x, y, width) => {
    const r = 38, cx = x + r + 6, cy = y + 56
    c.donut(cx, cy, r, 15, segments.map(item => ({ value: item.value, color: item.color })))
    c.text(center, cx, cy - 9, { size: 14, font: 'bold', color: ink, align: 'center' })
    c.text(sub, cx, cy + 6, { size: 6.6, color: muted, align: 'center' })
    const left = x + 2 * r + 24
    segments.slice(0, 6).forEach((item, index) => {
      const top = y + 8 + index * 17
      c.circle(left + 3.5, top + 5, 3.5, { fill: item.color })
      c.text(item.label, left + 12, top, { size: 7.8, font: 'medium', color: slate, width: width - (left - x) - 52, maxLines: 1 })
      c.text(item.text, x + width, top, { size: 7.8, font: 'semibold', color: ink, align: 'right' })
    })
  })
}
const emptyBody = (message: string): Body => custom(44, (c, x, y, width) => { c.text(message, x, y + 12, { size: 8.4, color: faint, width }) })

export function cover(flow: Flow, data: ReportData, context: ReportContext, assets: ReportAssets) {
  const c = flow.canvas
  flow.blankPage()
  c.rect(0, 0, PAGE.width, PAGE.height, { fill: navy })
  const split = 440
  if (assets.hero) {
    c.rect(split, 0, PAGE.width - split, PAGE.height, { fill: '#10244d' })
    void c.image(assets.hero, split, 0, PAGE.width - split, PAGE.height, { fit: 'cover' })
    c.rect(split, 0, 6, PAGE.height, { fill: accentOf('overview') })
  } else {
    c.rect(split, 0, PAGE.width - split, PAGE.height, { fill: '#10244d' })
    for (const [index, key] of (['overview', 'building', 'envelope', 'hvac', 'testing', 'utilities'] as const).entries()) {
      c.rect(split + 40 + (index % 2) * 150, 90 + Math.floor(index / 2) * 150, 138, 138, { fill: shade(accentOf(key), 0.35), radius: 24 })
      c.icon(sections[key].icon, split + 40 + (index % 2) * 150 + 41, 90 + Math.floor(index / 2) * 150 + 41, 56, '#ffffff', 1.4)
    }
  }
  // Placeholder for the company mark until branding is configured.
  if (assets.logo) void c.image(assets.logo, MARGIN + 6, 44, 120, 36, { fit: 'contain' })
  else {
    c.rect(MARGIN + 6, 44, 34, 34, { stroke: '#3b5287', strokeWidth: 1, radius: 9 })
    c.text('YOUR LOGO', MARGIN + 50, 55, { size: 8, font: 'semibold', color: '#7b93c9' })
    c.text('Company name', MARGIN + 50, 66, { size: 7, color: '#5a73ab' })
  }
  c.text('RESIDENTIAL ENERGY ASSESSMENT', MARGIN + 6, 150, { size: 9, font: 'bold', color: '#7cb0ff' })
  c.text(data.address || 'Property address not recorded', MARGIN + 6, 168, { size: 30, font: 'bold', color: '#ffffff', width: split - 90, maxLines: 3, lineHeight: 36 })
  const addressHeight = Math.min(3, c.lines(data.address || 'Property address not recorded', 30, 'bold', split - 90).length) * 36
  if (data.addressDetails) c.text(data.addressDetails, MARGIN + 6, 178 + addressHeight, { size: 12, color: '#c7d6f5' })
  const date = data.date ?? assets.generatedAt.slice(0, 10)
  const badges: [string, string][] = [[data.status, '#2563eb'], [`Audit date ${date}`, '#0d9488']]
  let bx = MARGIN + 6
  for (const [text, color] of badges) bx += c.pill(bx, 206 + addressHeight, text, { bg: shade(color, 0.25), fg: '#ffffff', size: 8, height: 18 }) + 8

  const metrics: { icon: Parameters<Canvas['iconChip']>[0]; label: string; value: string; color: string }[] = []
  const area = measureText(context.job.building.conditionedArea, 0)
  if (area) metrics.push({ icon: 'ruler', label: 'Conditioned area', value: area, color: accentOf('building') })
  const air = airTightness(context.job)
  if (air?.ach50 != null) metrics.push({ icon: 'wind', label: 'Air leakage', value: `${group(air.ach50, 1)} ACH50`, color: accentOf('testing') })
  if (context.allocation.zones.length) metrics.push({ icon: 'hvac', label: 'HVAC zones', value: String(context.allocation.zones.length), color: accentOf('hvac') })
  const findings = safetyFindings(context.job).length
  metrics.push({ icon: 'shield', label: 'Safety findings', value: String(findings), color: findings ? '#e11d48' : '#16a34a' })
  const tileWidth = (split - 2 * MARGIN - 12 * 3) / 4
  metrics.slice(0, 4).forEach((metric, index) => {
    const x = MARGIN + 6 + index * (tileWidth + 12), y = PAGE.height - 150
    c.rect(x, y, tileWidth, 74, { fill: '#10244d', radius: 12, stroke: '#223a70', strokeWidth: 0.8 })
    c.iconChip(metric.icon, x + 10, y + 10, 20, metric.color, '#ffffff', 6)
    c.text(metric.value, x + 10, y + 38, { size: 12.5, font: 'bold', color: '#ffffff', width: tileWidth - 14, maxLines: 1 })
    c.text(metric.label.toUpperCase(), x + 10, y + 57, { size: 5.8, font: 'semibold', color: '#8fa7d8', width: tileWidth - 12, maxLines: 1 })
  })
  c.text(`Prepared ${assets.generatedAt.slice(0, 10)}  ·  Home Audit`, MARGIN + 6, PAGE.height - 40, { size: 8, color: '#7b93c9' })
}

const sliceText = (slice: Slice) => slice.area > 0 ? `${group(slice.area, 0)} sq ft` : `${slice.count}`

export function overview(flow: Flow, context: ReportContext) {
  const job = context.job
  flow.begin('overview', 'Dashboard of the key results from this assessment')
  const air = airTightness(job)
  const findings = safetyFindings(job)
  const systems = job.hvacSystems.length
  const tiles = [
    stat({ span: 3, label: 'Conditioned area', value: measureText(job.building.conditionedArea, 0)?.replace(' sq ft', '') ?? '—', unit: 'sq ft', icon: 'ruler', accent: accentOf('building') }),
    stat({ span: 3, label: 'Air leakage', value: air?.ach50 != null ? group(air.ach50, 1) : '—', unit: 'ACH50', icon: 'wind', accent: accentOf('testing'), sub: air?.ach50 != null ? achRating(air.ach50).text : 'Not tested' }),
    stat({ span: 3, label: 'HVAC equipment', value: String(systems), unit: systems === 1 ? 'system' : 'systems', icon: 'hvac', accent: accentOf('hvac'), sub: `${context.allocation.zones.length} zones` }),
    stat({ span: 3, label: 'Safety findings', value: String(findings.length), icon: 'shield', accent: findings.length ? '#e11d48' : '#16a34a', sub: findings.some(item => item.tone === 'bad') ? 'Action needed' : findings.length ? 'Follow up' : 'None recorded' }),
  ]
  flow.grid(tiles)

  const mix = envelopeMix(job)
  const zones = zoneViews(context)
  const zoneSegments = (pick: 'heating' | 'cooling') => zones.filter(zone => (zone[pick] ?? 0) > 0)
    .map(zone => ({ label: `Zone ${zone.number}`, value: zone[pick] ?? 0, color: zone.color, text: `${group(zone[pick] ?? 0, 0)}%` }))
  const heat = zoneSegments('heating'), cool = zoneSegments('cooling')
  flow.grid([
    card({ title: 'Envelope area mix', icon: 'envelope', accent: accentOf('envelope'), span: 4 }, mix.length
      ? donutBody(mix.map(slice => ({ label: slice.label, value: Math.max(slice.area, 0.01), color: slice.color, text: sliceText(slice) })), String(mix.reduce((sum, slice) => sum + slice.count, 0)), 'COMPONENTS')
      : emptyBody('No envelope components recorded.')),
    card({ title: 'Heating load by zone', icon: 'flame', accent: accentOf('hvac'), span: 4 }, heat.length
      ? donutBody(heat, `${zones.length}`, 'ZONES') : emptyBody('Create HVAC zones to see how heating is shared.')),
    card({ title: 'Cooling load by zone', icon: 'snow', accent: '#0ea5e9', span: 4 }, cool.length
      ? donutBody(cool, `${zones.length}`, 'ZONES') : emptyBody('Create HVAC zones to see how cooling is shared.')),
  ])
  flow.grid([
    card({ title: 'Air tightness', icon: 'wind', accent: accentOf('testing'), span: 4 }, airGauge(air)),
    card({ title: 'Key findings', icon: 'alert', accent: accentOf('testing'), span: 8, badge: findings.length ? { text: `${findings.length} recorded`, tone: findings.some(item => item.tone === 'bad') ? 'bad' : 'warn' } : undefined },
      findings.length
        ? list(findings.slice(0, 5).map(item => ({ primary: item.observation, secondary: [item.location, item.note].filter(Boolean).join(' · ') || undefined, trailing: item.severity, tone: item.tone })), accentOf('testing'))
        : emptyBody('No safety observations were recorded during this assessment.')),
  ])
}

function airGauge(air: ReturnType<typeof airTightness>): Body {
  return custom(132, (c, x, y, width) => {
    if (!air || air.ach50 === null) { c.text('No blower door result recorded.', x, y + 10, { size: 8.4, color: faint }); return }
    const cx = x + width / 2, cy = y + 74, r = Math.min(width / 2 - 14, 70)
    c.gauge(cx, cy, r, 11, achBands, 20, air.ach50)
    c.text('0', cx - r, cy + 8, { size: 6.5, color: faint, align: 'center' })
    c.text('20+', cx + r, cy + 8, { size: 6.5, color: faint, align: 'center' })
    c.text(group(air.ach50, 1), cx - 16, cy + 14, { size: 17, font: 'bold', color: ink, align: 'center' })
    c.text('ACH50', cx - 16, cy + 34, { size: 6.8, font: 'semibold', color: muted, align: 'center' })
    const rating = achRating(air.ach50)
    c.pill(cx + 6, cy + 18, rating.text, { bg: rating.tone === 'good' ? '#dcfce7' : rating.tone === 'warn' ? '#fef3c7' : '#ffe4e6', fg: rating.tone === 'good' ? '#166534' : rating.tone === 'warn' ? '#92400e' : '#9f1239', size: 7.4, dot: true, align: 'left' })
  })
}

export function property(flow: Flow, data: ReportData) {
  const overviewGroup = find(data, /overview/i), building = find(data, /household/i)
  if (!overviewGroup && !building) return
  flow.begin('property', 'Customer, property, program and household details')
  if (overviewGroup) flow.grid(sectionCards(overviewGroup, accentOf('property')))
  if (building) {
    flow.begin('building', 'Structure, foundation and occupants')
    flow.grid(sectionCards(building, accentOf('building')))
  }
}

export function envelope(flow: Flow, data: ReportData, context: ReportContext) {
  const g = find(data, /envelope/i)
  const mix = envelopeMix(context.job)
  if (!g && !mix.length) return
  flow.begin('envelope', 'Walls, ceilings, floors, windows and doors')
  if (mix.length) {
    flow.grid([
      card({ title: 'Area breakdown', icon: 'layers', accent: accentOf('envelope'), span: 12 }, custom(mix.length * 22 + 4, (c, x, y, width) => {
        const max = Math.max(...mix.map(slice => slice.area || slice.count), 1)
        mix.forEach((slice, index) => {
          const top = y + index * 22
          c.text(slice.label, x, top + 1, { size: 8.4, font: 'medium', color: slate })
          c.bar(x + 110, top + 1, width - 260, 9, (slice.area || slice.count) / max, slice.color)
          c.text(`${sliceText(slice)}  ·  ${slice.count} ${slice.count === 1 ? 'item' : 'items'}`, x + width, top + 1, { size: 8, font: 'semibold', color: ink, align: 'right' })
        })
      })),
    ])
  }
  if (g) flow.grid(sectionCards(g, accentOf('envelope')))
}

const meter = (c: Canvas, x: number, y: number, width: number, labelText: string, valueText: string, ratio: number, color: string) => {
  c.text(labelText.toUpperCase(), x, y, { size: 6.4, font: 'semibold', color: muted })
  c.text(valueText, x + width, y, { size: 7.4, font: 'semibold', color: ink, align: 'right' })
  c.bar(x, y + 11, width, 5, ratio, color)
}
function equipmentBody(item: EquipmentView): Body {
  return custom(96, (c, x, y, width) => {
    c.text(item.title, x, y, { size: 9.4, font: 'bold', color: ink, width, maxLines: 1 })
    c.text(item.subtitle || 'Make and model not recorded', x, y + 13, { size: 7.6, color: muted, width, maxLines: 1 })
    const age = ageTone(item.ageYears)
    meter(c, x, y + 32, width, 'Age', age.text, item.ageYears === null ? 0 : Math.min(1, item.ageYears / 25), age.color)
    if (item.efficiency) meter(c, x, y + 58, width, item.efficiency.label, `${group(item.efficiency.value, 1)}${item.efficiency.label === 'AFUE' ? '%' : ''}`, item.efficiency.ratio, accentOf('hvac'))
    else c.text('Efficiency rating not recorded', x, y + 60, { size: 7.4, color: faint })
    if (item.capacity) c.pill(x + width, y - 2, item.capacity, { bg: tint(accentOf('hvac'), 0.88), fg: accentOf('hvac'), size: 6.8, height: 13, align: 'right' })
  })
}

export function hvac(flow: Flow, data: ReportData, context: ReportContext) {
  const g = find(data, /HVAC/i)
  const zones = zoneViews(context)
  const unzoned = unzonedEquipment(context)
  if (!g && !zones.length && !unzoned.length) return
  flow.begin('hvac', 'Zones, equipment, distribution and hot water')
  if (zones.length) {
    flow.heading('HVAC zones', `${zones.length} ${zones.length === 1 ? 'zone' : 'zones'} · shared with Home Layout`)
    flow.grid(zones.map(zone => card({
      title: `Zone ${zone.number}`, accent: zone.color, span: 6,
      badge: { text: `${group(zone.areaFt2, 0)} sq ft`, bg: tint(zone.color, 0.86), fg: shade(zone.color, 0.3) },
    }, stack([
      custom(30, (c, x, y, width) => {
        c.circle(x + 11, y + 11, 11, { fill: zone.color })
        c.text(String(zone.number), x + 11, y + 5.5, { size: 11, font: 'bold', color: '#ffffff', align: 'center' })
        const halfWidth = (width - 36) / 2
        meter(c, x + 30, y, halfWidth, 'Heating', zone.heating === null ? '—' : `${group(zone.heating, 0)}%${zone.heatingEstimated ? ' est.' : ''}`, (zone.heating ?? 0) / 100, '#ea580c')
        meter(c, x + 36 + halfWidth, y, halfWidth, 'Cooling', zone.cooling === null ? '—' : `${group(zone.cooling, 0)}%${zone.coolingEstimated ? ' est.' : ''}`, (zone.cooling ?? 0) / 100, '#0ea5e9')
      }),
      ...(zone.floors.length ? [chips(zone.floors.map(name => ({ text: name, color: zone.color })), zone.color)] : []),
      ...(zone.equipment.length ? zone.equipment.map(equipmentBody) : [emptyBody('No equipment assigned to this zone.')]),
    ], 8))))
  }
  if (unzoned.length) {
    flow.heading('Equipment not assigned to a zone')
    flow.grid(unzoned.map(item => card({ accent: accentOf('hvac'), span: 6 }, equipmentBody(item))))
  }
  if (g) {
    const details = [...g.children.filter(child => !/zone|hvac system|load group/i.test(child.title)).flatMap(child => recordCards(child, accentOf('hvac'))),
      ...(g.lines.length ? recordCards({ ...g, children: [] }, accentOf('hvac')) : [])]
    if (details.length) { flow.heading('Details'); flow.grid(details) }
  }
}

export function testing(flow: Flow, data: ReportData, context: ReportContext) {
  const g = find(data, /Diagnostics/i)
  const findings = safetyFindings(context.job)
  if (!g && !findings.length) return
  flow.begin('testing', 'Blower door, combustion safety, ventilation and duct testing')
  const air = airTightness(context.job)
  flow.grid([
    card({ title: 'Air leakage', icon: 'wind', accent: accentOf('testing'), span: 4 }, air ? stack([airGauge(air), facts([
      ...(air.cfm50 != null ? [{ label: 'CFM at 50 Pa', value: group(air.cfm50, 0) }] : []), { label: 'Source', value: air.source },
    ], { columns: 2 })], 6) : emptyBody('No blower door result recorded.')),
    card({ title: 'Safety findings', icon: 'shield', accent: accentOf('testing'), span: 8 }, findings.length
      ? list(findings.map(item => ({ primary: item.observation, secondary: [item.location, item.note].filter(Boolean).join(' · ') || undefined, trailing: item.severity, tone: item.tone })), accentOf('testing'))
      : emptyBody('No safety observations were recorded.')),
  ])
  if (g) flow.grid(g.children.filter(child => !/safety$/i.test(child.title)).flatMap(child => recordCards(child, accentOf('testing'))))
}

function fuelChart(series: FuelSeries, pick: 'cost' | 'usage'): Body {
  return custom(104, (c, x, y, width) => {
    const values = series.points.map(point => point[pick] ?? 0)
    const max = Math.max(...values, 1)
    const slot = width / series.points.length, barWidth = Math.min(22, slot * 0.62)
    const base = y + 80
    c.line(x, base, x + width, base, line, 0.75)
    series.points.forEach((point, index) => {
      const height = values[index] / max * 62
      const left = x + index * slot + (slot - barWidth) / 2
      if (height > 0) c.rect(left, base - height, barWidth, height, { fill: series.color, radius: Math.min(3, barWidth / 3) })
      c.text(point.label, left + barWidth / 2, base + 5, { size: 6.4, color: muted, align: 'center' })
      if (slot > 30 && values[index] > 0) c.text(pick === 'cost' ? money(values[index]) : group(values[index], 0), left + barWidth / 2, base - height - 9, { size: 6, font: 'semibold', color: slate, align: 'center' })
    })
  })
}
export function utilities(flow: Flow, context: ReportContext) {
  const series = utilitySeries(context.job)
  if (!series.length) return
  flow.begin('utilities', 'Monthly cost and usage from the utility bills provided')
  flow.grid(series.flatMap(item => [
    card({ title: `${item.fuel} cost`, icon: 'bolt', accent: item.color, span: 6, badge: item.annualCost ? { text: `${money(item.annualCost)} total`, bg: tint(item.color, 0.86), fg: shade(item.color, 0.3) } : undefined }, fuelChart(item, 'cost')),
    card({ title: `${item.fuel} usage`, icon: 'chart', accent: item.color, span: 6, badge: item.annualUsage ? { text: `${group(item.annualUsage, 0)} ${units[item.unit] ?? item.unit.replaceAll('_', ' ')}`, bg: tint(item.color, 0.86), fg: shade(item.color, 0.3) } : undefined }, fuelChart(item, 'usage')),
  ]))
}

export function floorplans(flow: Flow, context: ReportContext, assets: ReportAssets) {
  assets.floors.forEach((floor, index) => {
    flow.begin('layout', index === 0 ? 'Floorplans with HVAC zone outlines' : '')
    const zones = zoneViews(context)
    const matching = zones.filter(zone => zone.floors.includes(floor.label))
    const legend = matching.length ? matching : zones
    flow.row([
      card({ title: floor.label, icon: 'layout', accent: accentOf('layout'), span: 9 }, custom(Math.max(120, flow.remaining() - 60), (canvas, x, y, width, height) => {
        void canvas.image(floor.image, x, y, width, height, { fit: 'contain' })
      })),
      card({ title: 'Zones', icon: 'hvac', accent: accentOf('hvac'), span: 3 }, legend.length ? stack(legend.map(zone => custom(34, (canvas, x, y, width) => {
        canvas.circle(x + 9, y + 9, 9, { fill: zone.color })
        canvas.text(String(zone.number), x + 9, y + 4.2, { size: 9, font: 'bold', color: '#ffffff', align: 'center' })
        canvas.text(`Zone ${zone.number}`, x + 24, y, { size: 8.4, font: 'semibold', color: ink, width: width - 24 })
        canvas.text(`${group(zone.areaFt2, 0)} sq ft`, x + 24, y + 11, { size: 7.4, color: muted })
      })), 4) : emptyBody('No HVAC zones defined.')),
    ])
  })
}

export function gallery(flow: Flow, assets: ReportAssets) {
  if (!assets.photos.length) return
  flow.begin('photos', `${assets.photos.length} selected ${assets.photos.length === 1 ? 'photograph' : 'photographs'}`)
  flow.grid(assets.photos.map(photo => card({ accent: accentOf('photos'), span: 4 }, custom(
    (c, width) => 128 + (photo.caption ? Math.min(3, c.lines(photo.caption, 7.8, 'regular', width).length) * 10 + 6 : 0) + 14,
    (c, x, y, width) => {
      void c.image(photo.image, x, y, width, 128, { radius: 6, fit: 'cover' })
      c.text(photo.label, x, y + 134, { size: 8.4, font: 'semibold', color: ink, width, maxLines: 1 })
      if (photo.caption) c.text(photo.caption, x, y + 146, { size: 7.8, color: muted, width, maxLines: 3, lineHeight: 10 })
    },
  ))))
}

export function notes(flow: Flow, data: ReportData) {
  const g = find(data, /^Notes/i)
  if (!g) return
  flow.begin('notes', 'Auditor notes and context')
  const blocks = (item: ReportGroup): ReturnType<typeof card>[] => [
    ...(item.lines.length ? [card({ title: item.title, accent: accentOf('notes'), span: 12 }, paragraphs(item.lines.map(entry => entry.text)))] : []),
    ...item.children.flatMap(blocks),
  ]
  flow.grid(blocks(g))
}

export function appendix(flow: Flow, data: ReportData) {
  flow.begin('appendix', 'Every recorded observation, grouped as entered')
  for (const g of data.groups) {
    flow.heading(g.title)
    flow.grid(sectionCards(g, accentOf('appendix')))
  }
}
