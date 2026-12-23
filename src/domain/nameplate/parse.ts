// Turns recognized nameplate text into candidate values. Nothing here is saved: an auditor confirms each value.
// Only text that is on the label (or a published serial-number pattern) produces a value. Anything else stays missing.

export const nameplateKeys = ['manufacturer', 'model', 'serialNumber', 'manufacturedYear', 'fuel', 'inputCapacity', 'outputCapacity',
  'coolingCapacity', 'afue', 'seer', 'seer2', 'eer', 'eer2', 'hspf', 'hspf2', 'tankCapacity', 'uef', 'ef'] as const
export type NameplateKey = typeof nameplateKeys[number]
export interface TextLine { text: string; confidence: number; box?: { x0: number; y0: number; x1: number; y1: number } }
export interface Reading {
  key: NameplateKey
  value: string | number
  // `derived` values are decoded from another value rather than printed on the label.
  source: 'read' | 'derived'
  confidence: number
  evidence: string
  note?: string
}

const brands: [RegExp, string][] = [
  [/\bCARRIER\b/, 'Carrier'], [/\bBRYANT\b/, 'Bryant'], [/\bPAYNE\b/, 'Payne'], [/\bTRANE\b/, 'Trane'], [/\bAMERICAN\s*STANDARD\b/, 'American Standard'],
  [/\bLENNOX\b/, 'Lennox'], [/\bGOODMAN\b/, 'Goodman'], [/\bAMANA\b/, 'Amana'], [/\bDAIKIN\b/, 'Daikin'], [/\bRHEEM\b/, 'Rheem'], [/\bRUUD\b/, 'Ruud'],
  [/\bYORK\b/, 'York'], [/\bCOLEMAN\b/, 'Coleman'], [/\bLUXAIRE\b/, 'Luxaire'], [/\bHEIL\b/, 'Heil'], [/\bTEMPSTAR\b/, 'Tempstar'], [/\bCOMFORTMAKER\b/, 'Comfortmaker'],
  [/\bMITSUBISHI\b/, 'Mitsubishi Electric'], [/\bFUJITSU\b/, 'Fujitsu'], [/\bLG\s*ELECTRONICS\b/, 'LG'], [/\bSAMSUNG\b/, 'Samsung'], [/\bBOSCH\b/, 'Bosch'],
  [/\bA\.?\s?O\.?\s*SMITH\b/, 'A. O. Smith'], [/\bBRADFORD\s*WHITE\b/, 'Bradford White'], [/\bSTATE\s+(WATER|INDUSTRIES|SELECT)\b/, 'State'], [/\bKENMORE\b/, 'Kenmore'],
  [/\bWHIRLPOOL\b/, 'Whirlpool'], [/\bRINNAI\b/, 'Rinnai'], [/\bNAVIEN\b/, 'Navien'], [/\bNORITZ\b/, 'Noritz'], [/\bTAKAGI\b/, 'Takagi'], [/\bAMERICAN\s*WATER\s*HEATER\b/, 'American Water Heater'],
  [/\bWEIL[\s-]*M[CE]LAIN\b/, 'Weil-McLain'], [/\bBURNHAM\b/, 'Burnham'], [/\bPEERLESS\b/, 'Peerless'], [/\bUTICA\b/, 'Utica'], [/\bVIESSMANN\b/, 'Viessmann'], [/\bBUDERUS\b/, 'Buderus'],
  [/\bLOCHINVAR\b/, 'Lochinvar'], [/\bTRIANGLE\s*TUBE\b/, 'Triangle Tube'], [/\bDUNKIRK\b/, 'Dunkirk'], [/\bSLANT[\s/-]*FIN\b/, 'Slant/Fin'], [/\bNEW\s*YORKER\b/, 'New Yorker'],
  [/\bARMSTRONG\b/, 'Armstrong'], [/\bDUCANE\b/, 'Ducane'], [/\bNORDYNE\b/, 'Nordyne'], [/\bFRIGIDAIRE\b/, 'Frigidaire'], [/\bMAYTAG\b/, 'Maytag'], [/\bJANITROL\b/, 'Janitrol'], [/\bWATERFURNACE\b/, 'WaterFurnace'],
]

const modelLabel = /\bM[O0]D(?:E[L1I]|\.)?(?:\s*(?:N[O0]\b\.?|NUMBER|NUM\b|#))?|\bM\/N\b/
const serialLabel = /\bSER(?:[I1L]A[L1I]|\.)?(?:\s*(?:N[O0]\b\.?|NUMBER|NUM\b|#))?|\bS\/N\b/
const identifier = /[A-Z0-9][A-Z0-9/.-]{3,}[A-Z0-9*]/g
const words = /^(?:NUMBER|SERIAL|MODEL|INPUT|OUTPUT|VOLTS|PHASE|TYPE|DATE|MFG|MFR|MANUFACTURED|FURNACE|WATER|HEATER|BOILER|UNIT|INDOOR|OUTDOOR|ITEM|PRODUCT)$/

const clean = (text: string) => text.toUpperCase().replace(/[|[\]{}“”"'`~_]+/g, ' ').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
const numeric = (text: string) => {
  const value = Number(text.replace(/[\s,]/g, '').replace(/O/g, '0'))
  return Number.isFinite(value) ? value : null
}
const candidates = (text: string) => (text.match(identifier) ?? [])
  .map(item => item.replace(/[.\-/]+$/, '')).filter(item => /\d/.test(item) && !words.test(item))

// Published date codes. Each applies only to its own brands and only when the digits form a real, past date.
const serialCodes: { brands: string[]; pattern: RegExp; year: (match: RegExpExecArray) => number; note: string }[] = [
  { brands: ['Carrier', 'Bryant', 'Payne'], pattern: /^(0[1-9]|[1-4]\d|5[0-3])(\d\d)[A-Z]\d{5}$/, year: m => Number(m[2]), note: 'week and year in the first four digits' },
  { brands: ['Goodman', 'Amana', 'Daikin'], pattern: /^(\d\d)(0[1-9]|1[0-2])\d{6}$/, year: m => Number(m[1]), note: 'year and month in the first four digits' },
  { brands: ['Lennox'], pattern: /^\d\d(\d\d)[A-HJ-M]\d{5}$/, year: m => Number(m[1]), note: 'year in the third and fourth digits' },
  { brands: ['Rheem', 'Ruud'], pattern: /^[A-Z]{0,2}(0[1-9]|[1-4]\d|5[0-3])(\d\d)\d{4,6}$/, year: m => Number(m[2]), note: 'week and year after the leading letters' },
]

export function decodeSerialYear(manufacturer: string, serial: string, currentYear: number): { year: number; note: string } | null {
  for (const code of serialCodes) {
    if (!code.brands.includes(manufacturer)) continue
    const match = code.pattern.exec(serial.replace(/[\s-]/g, ''))
    if (!match) continue
    const short = code.year(match)
    const year = 2000 + short <= currentYear ? 2000 + short : 1900 + short
    if (year < 1980 || year > currentYear) continue
    return { year, note: `Decoded from the serial number (${manufacturer}: ${code.note})` }
  }
  return null
}

export function parseNameplate(input: readonly TextLine[], currentYear: number): Reading[] {
  const lines = input.map(line => ({ ...line, text: clean(line.text) })).filter(line => line.text.length > 1)
  const found = new Map<NameplateKey, Reading>()
  const add = (key: NameplateKey, value: string | number | null, line: TextLine, extra: Partial<Reading> = {}) => {
    if (value === null || value === '') return
    const reading: Reading = { key, value, source: 'read', confidence: Math.round(line.confidence), evidence: line.text, ...extra }
    const current = found.get(key)
    if (!current || current.source === 'derived' && reading.source === 'read' || current.source === reading.source && reading.confidence > current.confidence)
      found.set(key, reading)
  }
  const amount = (key: NameplateKey, line: TextLine, pattern: RegExp, low: number, high: number) => {
    const match = pattern.exec(line.text)
    // A number that keeps going (SEER 160) was misread, so none of it is used.
    if (!match || /^[\d.,]*\d/.test(line.text.slice(match.index + match[0].length))) return
    const value = numeric(match[1])
    if (value !== null && value >= low && value <= high) add(key, value, line)
  }

  // The value for a label printed on its own: beside it, or directly under it. Position decides when it is known.
  const near = (line: typeof lines[number], index: number) => {
    const { box } = line
    const usable = (other: typeof line) => other !== line && !modelLabel.test(other.text) && !serialLabel.test(other.text) && candidates(other.text).length > 0
    if (!box) return lines[index + 1] && usable(lines[index + 1]) ? lines[index + 1] : undefined
    const height = box.y1 - box.y0
    return lines.filter(usable).flatMap(other => {
      if (!other.box) return []
      const down = other.box.y0 - box.y1, right = other.box.x0 - box.x1
      const sameRow = Math.abs((other.box.y0 + other.box.y1) / 2 - (box.y0 + box.y1) / 2) < height * 0.6
      if (sameRow && right > -height * 0.3 && right < height * 12) return [{ other, distance: right }]
      const above = other.box.x0 < box.x1 && other.box.x1 > box.x0 && Math.abs(other.box.x0 - box.x0) < Math.max(height * 5, (box.x1 - box.x0) * 0.6)
      return above && down > -height * 0.5 && down < height * 2.5 ? [{ other, distance: down + height }] : []
    }).sort((a, b) => a.distance - b.distance)[0]?.other
  }

  // Capacities are stored in Btu/h, so the unit printed with the number decides whether it can be used.
  const capacity = (key: NameplateKey, line: TextLine, pattern: RegExp, low: number, high: number) => {
    const match = pattern.exec(line.text)
    if (!match) return
    const after = line.text.slice(match.index + match[0].length)
    const value = numeric(match[1])
    if (value === null || /^[\d.,]*\d/.test(after) || /^\s*(?:V|VOLTS?|VAC|A|AMPS?|HZ|PH|CFM|PSIG?)\b/.test(after)) return
    const power = /^\s*(K\s*W|W|WATTS?|KILOWATTS?)\b/.exec(after)?.[1] ??
      (/BTU/.test(line.text) ? undefined : /\b(K\s*W|WATTS?|KILOWATTS?)\b/.exec(line.text)?.[1])
    if (power) {
      const btu = Math.round(value * (power.startsWith('K') ? 1000 : 1) * 3.412142 / 10) * 10
      if (btu >= low && btu <= high) add(key, btu, line, { source: 'derived', note: `Converted from ${match[1].trim()} ${power.startsWith('K') ? 'kW' : 'W'}` })
    } else if (value >= low && value <= high)
      add(key, value, line, /BTU/.test(line.text) ? {} : { note: 'No unit was read beside this number. Confirm it is Btu/h' })
  }

  for (const line of lines) for (const [pattern, name] of brands) if (pattern.test(line.text)) add('manufacturer', name, line)

  lines.forEach((line, index) => {
    const next = lines[index + 1]
    const model = modelLabel.exec(line.text), serial = serialLabel.exec(line.text)
    if (model && serial) {
      // Side by side: values follow each label, or sit in the same order on the next line.
      const [first, second] = model.index < serial.index ? [model, serial] : [serial, model]
      const inline = [candidates(line.text.slice(first.index + first[0].length, second.index))[0], candidates(line.text.slice(second.index + second[0].length))[0]]
      const below = next && !inline[0] && !inline[1] ? candidates(next.text) : []
      const values = below.length === 2 ? below : inline
      const from = below.length === 2 ? next : line
      const keys: NameplateKey[] = first === model ? ['model', 'serialNumber'] : ['serialNumber', 'model']
      keys.forEach((key, i) => add(key, values[i] ?? null, from))
    } else for (const [match, key] of [[model, 'model'], [serial, 'serialNumber']] as const) {
      if (!match) continue
      const inline = candidates(line.text.slice(match.index + match[0].length))[0]
      const alone = line.text.slice(match.index + match[0].length).replace(/[\s:.#-]/g, '') === ''
      const other = !inline && alone ? near(line, index) : undefined
      add(key, inline ?? (other ? candidates(other.text)[0] : null), other ?? line)
    }

    const text = line.text
    const date = /(?:MFG|MFR|MFD|MANUFACTURED|DATE\s*OF\s*MAN\w*|MAN\w*\s*DATE|DATE)\D{0,14}?(?:(\d{1,2})\s*[/.-]\s*)?(?:\d{1,2}\s*[/.-]\s*)?((?:19|20)\d\d)\b/.exec(text)
    if (date && Number(date[2]) >= 1950 && Number(date[2]) <= currentYear) add('manufacturedYear', Number(date[2]), line)

    if (/NATURAL|\bNAT\.?\s*GAS\b/.test(text) && !/PROPANE|\bL\.?P\.?\b/.test(text)) add('fuel', 'natural_gas', line)
    else if (/PROPANE|\bL\.?P\.?\s*GAS\b|\bLP\b/.test(text) && !/NATURAL|\bNAT\b/.test(text)) add('fuel', 'propane', line)
    else if (/\bFUEL\s*OIL\b|\bNO\.?\s*2\s*OIL\b|#\s*2\b.*\bOIL\b/.test(text)) add('fuel', 'fuel_oil', line)

    const btu = String.raw`[^\d]{0,24}(\d{1,3}(?:[,\s]\d{3})+|\d{4,6}|\d{1,2}(?:\.\d{1,2})?(?=\s*K\s*W\b))`
    if (!/MIN(?:IMUM)?\b/.test(text) || /MAX/.test(text)) capacity('inputCapacity', line, new RegExp(String.raw`\bINPUT\b${btu}`), 5000, 500000)
    if (!/COOLING/.test(text)) capacity('outputCapacity', line, new RegExp(String.raw`\b(?:OUTPUT|HEATING\s*CAP\w*)\b${btu}`), 5000, 500000)
    capacity('coolingCapacity', line, new RegExp(String.raw`\bCOOLING\s*(?:CAP\w*|OUTPUT)?${btu}`), 5000, 240000)
    amount('afue', line, /\bA\.?F\.?U\.?E\.?\b[^\d]{0,12}(\d{2}(?:\.\d)?)/, 50, 99.9)
    amount('seer2', line, /\bSEER\s*2\b[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 6, 42)
    amount('seer', line, /\bSEER\b(?!\s*2\b)[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 6, 42)
    amount('eer2', line, /(?<!S)\bEER\s*2\b[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 5, 30)
    amount('eer', line, /(?<!S)\bEER\b(?!\s*2\b)[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 5, 30)
    amount('hspf2', line, /\bHSPF\s*2\b[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 4, 16)
    amount('hspf', line, /\bHSPF\b(?!\s*2\b)[^\d]{0,8}(\d{1,2}(?:\.\d{1,2})?)/, 4, 16)
    amount('uef', line, /\b(?:UEF|UNIFORM\s*ENERGY\s*FACTOR)\b[^\d]{0,8}(\d?\.\d{1,2})/, 0.3, 5)
    if (!/UNIFORM/.test(text)) amount('ef', line, /\b(?:EF|ENERGY\s*FACTOR)\b[^\d]{0,8}(\d?\.\d{1,2})/, 0.3, 5)
    // Recovery and first-hour ratings are also printed in gallons.
    if (/RECOVERY|FIRST\s*HOUR|\bFHR\b|\/\s*HR|PER\s*HOUR|\bGPH\b|\bGPM\b|PER\s*MIN/.test(text)) return
    amount('tankCapacity', line, /(\d{2,3}(?:\.\d)?)\s*(?:U\.?\s?S\.?\s*)?GAL(?:LON|S|\b)/, 2, 130)
    amount('tankCapacity', line, /\b(?:CAP(?:ACITY)?|STORAGE)\b.{0,12}?\bGAL\w*\.?[^\d]{0,6}(\d{2,3}(?:\.\d)?)/, 2, 130)
  })

  if (found.has('model') && found.get('serialNumber')?.value === found.get('model')?.value) found.delete('serialNumber')
  const manufacturer = found.get('manufacturer'), serial = found.get('serialNumber')
  if (manufacturer && serial && !found.has('manufacturedYear')) {
    const decoded = decodeSerialYear(String(manufacturer.value), String(serial.value), currentYear)
    if (decoded) found.set('manufacturedYear', { key: 'manufacturedYear', value: decoded.year, source: 'derived',
      confidence: Math.min(manufacturer.confidence, serial.confidence), evidence: serial.evidence, note: decoded.note })
  }
  return nameplateKeys.flatMap(key => found.get(key) ?? [])
}

// Two passes read the same label differently. A value both agree on is more trustworthy than either alone.
export function mergeReadings(passes: readonly Reading[][]): Reading[] {
  return nameplateKeys.flatMap(key => {
    const all = passes.flatMap(pass => pass.filter(item => item.key === key))
    if (!all.length) return []
    const best = [...all].sort((a, b) => Number(b.source === 'read') - Number(a.source === 'read') || b.confidence - a.confidence)[0]
    const agree = all.filter(item => item.value === best.value).length
    const conflict = all.find(item => item.value !== best.value && item.source === 'read')
    return [{ ...best, confidence: Math.max(0, Math.min(99, best.confidence + (agree > 1 ? 6 : 0) - (conflict ? 25 : 0))),
      ...(conflict && !best.note ? { note: `Also read as ${conflict.value}` } : {}) }]
  })
}
