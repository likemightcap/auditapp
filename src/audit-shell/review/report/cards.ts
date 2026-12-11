import { Canvas, tint } from './kit.ts'
import type { Block } from './flow.ts'
import type { IconName } from './icons.ts'
import { ink, muted, slate, tones, type Tone } from './theme.ts'

export interface Body {
  measure(c: Canvas, width: number): number
  draw(c: Canvas, x: number, y: number, width: number, height: number): void
  split?(c: Canvas, width: number, maxHeight: number): [Body, Body] | null
}
export interface CardSpec {
  title?: string; icon?: IconName; accent: string; span: number
  badge?: { text: string; tone?: Tone; bg?: string; fg?: string }
  tint?: boolean
}

const PAD = 12
const HEADER = 28

export function card(spec: CardSpec, body: Body): Block {
  const headerHeight = spec.title ? HEADER : 0
  const make = (content: Body, title = spec.title): Block => ({
    span: spec.span,
    measure: (c, width) => (title ? HEADER : 0) + PAD * 2 + content.measure(c, width - PAD * 2) - (title ? 4 : 0),
    draw(c, x, y, width, height) {
      c.shadowRect(x, y, width, height, 9, spec.tint ? tint(spec.accent, 0.95) : '#ffffff', spec.tint ? tint(spec.accent, 0.8) : '#e2e8f0')
      let top = y + PAD
      if (title) {
        if (spec.icon) c.iconChip(spec.icon, x + PAD, y + PAD - 1, 18, tint(spec.accent, 0.86), spec.accent, 5)
        c.text(title, x + PAD + (spec.icon ? 25 : 0), y + PAD + 2.2, { size: 9.4, font: 'bold', color: ink, width: width - PAD * 2 - 30 - (spec.badge ? 70 : 0), maxLines: 1 })
        if (spec.badge) {
          const tone = tones[spec.badge.tone ?? 'neutral']
          c.pill(x + width - PAD, y + PAD, spec.badge.text, { bg: spec.badge.bg ?? tone.bg, fg: spec.badge.fg ?? tone.fg, align: 'right', height: 15, size: 7 })
        }
        top += HEADER - 4
      }
      content.draw(c, x + PAD, top, width - PAD * 2, height - (top - y) - PAD)
    },
    split: content.split ? (c, width, maxHeight) => {
      const inner = maxHeight - (title ? HEADER : 0) - PAD * 2 + (title ? 4 : 0)
      const parts = content.split!(c, width - PAD * 2, inner)
      return parts ? [make(parts[0], title), make(parts[1], title ? `${spec.title} (continued)` : undefined)] : null
    } : undefined,
  })
  void headerHeight
  return make(body)
}

export interface Fact { label: string; value: string; tone?: Tone }
interface FactRow { items: { fact: Fact; x: number; w: number; lines: number }[]; height: number }

function factRows(c: Canvas, list: readonly Fact[], width: number, requested?: number): FactRow[] {
  const columns = Math.max(1, requested ?? Math.min(3, Math.floor(width / 112)))
  const colWidth = (width - 12 * (columns - 1)) / columns
  const rows: FactRow[] = []
  let current: FactRow | null = null, used = 0
  for (const fact of list) {
    const wide = columns > 1 && !fact.tone && (fact.value.length > 34 || fact.value.includes('\n'))
    const cols = wide ? columns : 1
    if (!current || used + cols > columns) { current = { items: [], height: 0 }; rows.push(current); used = 0 }
    const w = colWidth * cols + 12 * (cols - 1)
    const lines = fact.tone ? 1 : Math.min(wide ? 8 : 3, c.lines(fact.value || '—', 8.8, 'semibold', w).length)
    current.items.push({ fact, x: used * (colWidth + 12), w, lines })
    current.height = Math.max(current.height, 10 + (fact.tone ? 15 : lines * 11.6) + 6)
    used += cols
  }
  return rows
}

// Label-above-value tiles that flow across one to three columns.
export function facts(list: readonly Fact[], options: { columns?: number } = {}): Body {
  return {
    measure: (c, width) => factRows(c, list, width, options.columns).reduce((sum, row) => sum + row.height, 0),
    draw(c, x, y, width) {
      let top = y
      for (const row of factRows(c, list, width, options.columns)) {
        for (const { fact, x: dx, w, lines } of row.items) {
          c.text(fact.label.toUpperCase(), x + dx, top, { size: 6.6, font: 'semibold', color: muted, width: w, maxLines: 1 })
          const tone = fact.tone ? tones[fact.tone] : null
          if (tone) c.pill(x + dx, top + 8.5, fact.value, { bg: tone.bg, fg: tone.fg, size: 7.6 })
          else c.text(fact.value || '—', x + dx, top + 9.4, { size: 8.8, font: 'semibold', color: fact.value ? ink : '#94a3b8', width: w, maxLines: lines, lineHeight: 11.6 })
        }
        top += row.height
      }
    },
    split(c, width, maxHeight) {
      let total = 0, count = 0
      for (const row of factRows(c, list, width, options.columns)) {
        if (total + row.height > maxHeight) break
        total += row.height; count += row.items.length
      }
      return count > 0 && count < list.length ? [facts(list.slice(0, count), options), facts(list.slice(count), options)] : null
    },
  }
}

export interface Chip { text: string; tone?: Tone; color?: string }
// Wrapping bubbles, for concerns, scopes and similar short answers.
export function chips(list: readonly Chip[], accent: string): Body {
  const place = (c: Canvas, width: number) => {
    const placed: { chip: Chip; x: number; y: number; w: number }[] = []
    let x = 0, y = 0
    for (const chip of list) {
      const w = c.textWidth(chip.text, 7.8, 'semibold') + 18
      if (x > 0 && x + w > width) { x = 0; y += 22 }
      placed.push({ chip, x, y, w }); x += w + 6
    }
    return { placed, height: list.length ? y + 18 : 0 }
  }
  return {
    measure: (c, width) => place(c, width).height,
    draw(c, x, y, width) {
      for (const { chip, x: dx, y: dy } of place(c, width).placed) {
        const tone = chip.tone ? tones[chip.tone] : { bg: tint(accent, 0.88), fg: accent }
        c.pill(x + dx, y + dy, chip.text, { bg: chip.color ? tint(chip.color, 0.86) : tone.bg, fg: chip.color ?? tone.fg, size: 7.8, height: 17, dot: true })
      }
    },
  }
}

export function paragraphs(list: readonly string[], size = 8.8): Body {
  const gap = 6
  const heights = (c: Canvas, width: number) => list.map(text => c.textHeight(text, { size, width, lineHeight: size * 1.45 }))
  return {
    measure: (c, width) => heights(c, width).reduce((sum, h) => sum + h + gap, -gap),
    draw(c, x, y, width) {
      let top = y
      list.forEach((text, index) => { c.text(text, x, top, { size, color: slate, width, lineHeight: size * 1.45 }); top += heights(c, width)[index] + gap })
    },
    split(c, width, maxHeight) {
      const lh = size * 1.45
      const all = list.flatMap(text => c.lines(text, size, 'regular', width))
      const fit = Math.floor(maxHeight / lh)
      if (fit < 2 || fit >= all.length) return null
      return [paragraphs([all.slice(0, fit).join('\n')], size), paragraphs([all.slice(fit).join('\n')], size)]
    },
  }
}

export interface ListItem {
  primary: string; secondary?: string; trailing?: string; tone?: Tone; color?: string; icon?: IconName
}
// Rows with a coloured leading marker and an optional badge on the right.
export function list(items: readonly ListItem[], accent: string): Body {
  const rowHeight = (c: Canvas, item: ListItem, width: number) => {
    const text = width - 26 - (item.trailing ? c.textWidth(item.trailing, 7.2, 'semibold') + 24 : 0)
    return Math.max(24, 8 + c.textHeight(item.primary, { size: 8.8, font: 'semibold', width: text, maxLines: 2 }) +
      (item.secondary ? c.textHeight(item.secondary, { size: 7.6, width: text, maxLines: 3 }) + 1 : 0))
  }
  return {
    measure: (c, width) => items.reduce((sum, item) => sum + rowHeight(c, item, width) + 4, -4),
    draw(c, x, y, width) {
      let top = y
      for (const item of items) {
        const h = rowHeight(c, item, width)
        const tone = item.tone ? tones[item.tone] : null
        const color = item.color ?? tone?.fg ?? accent
        c.rect(x, top, width, h, { fill: tint(color, 0.93), radius: 6 })
        c.rect(x, top + 5, 3, h - 10, { fill: color, radius: 1.5 })
        const trail = item.trailing ? c.textWidth(item.trailing, 7.2, 'semibold') + 24 : 0
        if (item.icon) c.icon(item.icon, x + 10, top + 6, 11, color, 1.6)
        const left = x + (item.icon ? 26 : 12)
        const textWidth = width - (left - x) - 8 - trail
        const used = c.text(item.primary, left, top + 5, { size: 8.8, font: 'semibold', color: ink, width: textWidth, maxLines: 2 })
        if (item.secondary) c.text(item.secondary, left, top + 5 + used + 1, { size: 7.6, color: muted, width: textWidth, maxLines: 3 })
        if (item.trailing) c.pill(x + width - 7, top + (h - 15) / 2, item.trailing, { bg: tone?.bg ?? tint(color, 0.8), fg: tone?.fg ?? shadeOf(color), height: 15, size: 7.2, align: 'right' })
        top += h + 4
      }
    },
    split(c, width, maxHeight) {
      let total = 0, count = 0
      for (const item of items) {
        const next = total + rowHeight(c, item, width) + 4
        if (next - 4 > maxHeight) break
        total = next; count++
      }
      return count > 0 && count < items.length ? [list(items.slice(0, count), accent), list(items.slice(count), accent)] : null
    },
  }
}
const shadeOf = (color: string) => color.length === 7 ? `#${[1, 3, 5].map(i => Math.round(parseInt(color.slice(i, i + 2), 16) * 0.62).toString(16).padStart(2, '0')).join('')}` : color

export function custom(height: number | ((c: Canvas, width: number) => number), draw: (c: Canvas, x: number, y: number, width: number, height: number) => void): Body {
  return { measure: (c, width) => typeof height === 'number' ? height : height(c, width), draw }
}
export function stack(bodies: readonly Body[], gap = 10): Body {
  return {
    measure: (c, width) => bodies.reduce((sum, body) => sum + body.measure(c, width) + gap, -gap),
    draw(c, x, y, width) { let top = y; for (const body of bodies) { const h = body.measure(c, width); body.draw(c, x, top, width, h); top += h + gap } },
  }
}

// A free-standing coloured tile for headline numbers.
export function stat(spec: { span: number; label: string; value: string; sub?: string; icon: IconName; accent: string; unit?: string }): Block {
  return {
    span: spec.span,
    measure: () => 70,
    draw(c, x, y, width, height) {
      c.rect(x, y, width, height, { fill: tint(spec.accent, 0.9), radius: 10 })
      c.iconChip(spec.icon, x + 12, y + 12, 24, spec.accent, '#ffffff', 7)
      c.text(spec.label.toUpperCase(), x + 44, y + 13, { size: 6.8, font: 'semibold', color: shadeOf(spec.accent), width: width - 54, maxLines: 2, lineHeight: 8 })
      const valueWidth = c.textWidth(spec.value, 22, 'bold')
      c.text(spec.value, x + 12, y + 40, { size: 22, font: 'bold', color: ink, width: width - 20, maxLines: 1 })
      if (spec.unit) c.text(spec.unit, x + 14 + valueWidth, y + 50, { size: 8.5, font: 'semibold', color: shadeOf(spec.accent) })
      if (spec.sub) c.text(spec.sub, x + width - 12, y + 52, { size: 7.4, color: muted, align: 'right', width: width * 0.45, maxLines: 1 })
      void height
    },
  }
}
