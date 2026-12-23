import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import type { Reading, NameplateKey } from '../../../domain/nameplate/parse'
import { ModalHeading } from '../../DesignSystem'
import { Icon } from '../../Icon'
import { useEditingDialog } from '../../useEditingDialog'
import { confirmedValue, nameplateFields, type NameplateRecord, type NameplateTarget } from './applyNameplate'
import { readerMissing } from './warm'
import './nameplate.css'

interface Area { x: number; y: number; width: number; height: number }
interface Row { key: NameplateKey; input: string; use: boolean; reading: Reading }
const LONG_SIDE = 2200
const SURE = 80

async function open(file: Blob): Promise<HTMLCanvasElement> {
  // Decoding with the camera's orientation keeps sideways iPad photos upright.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser cannot open the photo.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}
function redraw(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width); canvas.height = Math.round(height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  draw(context)
  return canvas
}
const turn = (source: HTMLCanvasElement) => redraw(source.height, source.width, context => {
  context.translate(source.height, 0); context.rotate(Math.PI / 2); context.drawImage(source, 0, 0)
})
function crop(source: HTMLCanvasElement, area: Area | null) {
  if (!area) return source
  const width = area.width * source.width, height = area.height * source.height
  // Enlarging a small selection gives the reader letters of a workable size.
  const scale = Math.min(2.5, Math.max(1, 1500 / Math.max(width, height)))
  return redraw(width * scale, height * scale, context =>
    context.drawImage(source, area.x * source.width, area.y * source.height, width, height, 0, 0, width * scale, height * scale))
}

export function NameplateScanner({ item, separate, onApply, onClose }: {
  item: NameplateRecord
  // Two pieces of equipment share this record, so the auditor says which label this is.
  separate: boolean
  onApply: (target: NameplateTarget, values: Map<NameplateKey, string | number>) => void
  onClose: () => void
}) {
  const dialog = useEditingDialog()
  const camera = useRef<HTMLInputElement>(null), library = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const task = useRef<AbortController | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const heading = useId()
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null)
  const [area, setArea] = useState<Area | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [raw, setRaw] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<NameplateTarget>(item.kind === 'hvac' ? item.target : 'heating')
  const [overrides, setOverrides] = useState<ReadonlySet<NameplateKey>>(new Set())
  const current: NameplateRecord = item.kind === 'hvac' ? { ...item, target } : item
  const fields = nameplateFields(current)

  useEffect(() => () => task.current?.abort(), [])
  useEffect(() => {
    const view = preview.current
    if (!view || !photo) return
    view.width = photo.width; view.height = photo.height
    view.getContext('2d')?.drawImage(photo, 0, 0)
  }, [photo, rows])

  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setError(null); setRows(null); setArea(null); setOverrides(new Set())
    try { setPhoto(await open(file)) }
    catch { setError('This photo could not be opened. Take another one, or enter the values by hand.') }
  }
  const read = async () => {
    if (!photo || task.current) return
    const job = new AbortController()
    task.current = job
    setProgress(0); setError(null)
    try {
      const { recognizeLabel } = await import('./recognize').catch(() => { throw new Error(readerMissing) })
      const result = await recognizeLabel(crop(photo, area), setProgress, job.signal)
      setRaw(result.text)
      setRows(result.readings.map(reading => ({
        key: reading.key, input: String(reading.value), reading,
        // Clear printed values start selected. Anything uncertain, decoded or already recorded needs a deliberate tap.
        use: reading.source === 'read' && reading.confidence >= SURE && !reading.note,
      })))
    } catch (cause) {
      if (!job.signal.aborted) setError(cause instanceof Error ? cause.message : 'The label could not be read. Enter the values by hand.')
    } finally {
      task.current = null
      setProgress(null)
    }
  }
  const position = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) }
  }

  const shown = (rows ?? []).flatMap(row => {
    const field = fields.find(entry => entry.key === row.key)
    // A value already on the record is kept until the auditor taps to replace it.
    return field ? [{ ...row, field, value: confirmedValue(field, row.input), use: row.use && (field.recorded === null || overrides.has(row.key)) }] : []
  })
  const change = (key: NameplateKey, next: Partial<Row>) => {
    setRows(list => list?.map(row => row.key === key ? { ...row, ...next } : row) ?? null)
    if (next.use) setOverrides(set => new Set(set).add(key))
  }
  const missing = rows ? fields.filter(field => !shown.some(row => row.key === field.key)) : []
  const chosen = shown.filter(row => row.use)
  const replaced = chosen.filter(row => row.field.recorded !== null).length

  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-nameplate" aria-labelledby={heading}
    onCancel={event => {
      // A dismissed camera or photo picker also sends "cancel" up to here. Only Escape on the dialog closes it.
      event.stopPropagation()
      if (event.target === event.currentTarget) onClose()
    }}>
    <header className="audit-attic-modal-header">
      <ModalHeading id={heading} icon="scan" title="Scan nameplate" subtitle={rows ? 'Check each value against the label' : 'Read a label on this device'} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close scanner" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="audit-attic-modal-body">
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={event => { void choose(event.currentTarget) }} />
      <input ref={library} type="file" accept="image/*" hidden onChange={event => { void choose(event.currentTarget) }} />
      {error && <p role="alert" className="audit-nameplate-error">{error}</p>}
      {!photo && <div className="audit-nameplate-start">
        <Icon name="scan" />
        <p>Fill the frame with the label and avoid glare. Hold the iPad level with it.</p>
        <div>
          <button type="button" className="audit-button" onClick={() => camera.current?.click()}><Icon name="camera" />Take photo</button>
          <button type="button" className="audit-button audit-button-secondary" onClick={() => library.current?.click()}><Icon name="gallery" />Choose photo</button>
        </div>
        <small>The photo stays on this device and is not saved. Use Take photo in the audit to keep one.</small>
      </div>}
      {photo && <div className="audit-nameplate-work" data-results={rows !== null}>
        <div className="audit-nameplate-photo">
          <div className="audit-nameplate-frame" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}
            onPointerDown={event => {
              if (progress !== null || rows) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = position(event); setArea(null)
            }}
            onPointerMove={event => {
              const from = drag.current
              if (!from) return
              const to = position(event)
              setArea({ x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) })
            }}
            onPointerUp={() => {
              drag.current = null
              setArea(value => value && value.width > 0.05 && value.height > 0.03 ? value : null)
            }}
            onPointerCancel={() => { drag.current = null; setArea(null) }}>
            <canvas ref={preview} aria-label="Nameplate photo" role="img" />
            {area && <span className="audit-nameplate-area" style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }} />}
          </div>
          {progress === null && !rows && <div className="audit-nameplate-tools">
            <button type="button" className="audit-button audit-button-secondary" onClick={() => { setPhoto(turn(photo)); setArea(null) }}><Icon name="rotate" />Rotate</button>
            <button type="button" className="audit-button audit-button-secondary" onClick={() => camera.current?.click()}><Icon name="camera" />Retake</button>
            <small>{area ? 'Only the marked area will be read.' : 'Drag over the label to read just that part.'}</small>
          </div>}
          {progress !== null && <div className="audit-nameplate-progress" role="status">
            <progress value={progress} max={1} aria-label="Reading the label" />
            <span>Reading the label… {Math.round(progress * 100)}%</span>
          </div>}
        </div>
        {rows && <div className="audit-nameplate-results">
          {separate && <div className="audit-ff-choice" role="group" aria-label="Which equipment is this label on?">
            {(['heating', 'cooling'] as const).map(option => <button key={option} type="button" aria-pressed={target === option}
              onClick={() => { setTarget(option); setOverrides(new Set()) }}>{option === 'heating' ? 'Heating unit' : 'Cooling unit'}</button>)}
          </div>}
          {shown.length === 0 && <p>No values were recognized. Try a closer, straighter photo, or enter the values by hand.</p>}
          {shown.map(row => {
            const { field, reading } = row
            const tag = reading.source === 'derived' ? 'Decoded' : reading.confidence >= SURE && !reading.note ? 'Read' : 'Check'
            const id = `${heading}-${row.key}`
            const same = field.recorded?.toLowerCase() === (field.options?.find(option => option.code === row.input)?.label ?? row.input).toLowerCase()
            return <div key={row.key} className="audit-nameplate-row" data-use={row.use} data-invalid={row.value === null || undefined}>
              <input type="checkbox" checked={row.use} aria-label={`Use ${field.label}`} onChange={event => change(row.key, { use: event.target.checked })} />
              <label htmlFor={id}>{field.label}<i data-tag={tag}>{tag}</i></label>
              <span className="audit-nameplate-value">
                {field.options ? <select id={id} value={row.input} onChange={event => change(row.key, { input: event.target.value, use: true })}>
                  {!field.options.some(option => option.code === row.input) && <option value={row.input}>Not used for this equipment</option>}
                  {field.options.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
                </select> : <input id={id} type="text" value={row.input} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                  inputMode={typeof reading.value === 'number' ? 'decimal' : 'text'} onChange={event => change(row.key, { input: event.target.value, use: true })} />}
                {field.unit && <span>{field.unit}</span>}
              </span>
              <small>{row.value === null ? 'Enter a valid value to use this.' :
                [field.recorded !== null && (row.use ? `Replaces ${field.recorded}` : same ? 'Matches the audit' : `Keeping ${field.recorded}`),
                  row.key === 'manufacturedYear' && row.value !== null && `Sets approximate age to ${new Date().getFullYear() - Number(row.value)} years`,
                  reading.note ?? (tag === 'Check' ? `Label text: “${reading.evidence}”` : null)].filter(Boolean).join('. ')}</small>
            </div>
          })}
          {missing.length > 0 && <p className="audit-nameplate-missing"><b>Not found:</b> {missing.map(field => field.label).join(', ')}</p>}
          {raw && <details><summary>All text read</summary><pre>{raw}</pre></details>}
        </div>}
      </div>}
    </div>
    <footer className="audit-attic-modal-footer">
      {rows ? <>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { setRows(null); setOverrides(new Set()) }}>Scan again</button>
        <button type="button" className="audit-button" disabled={!chosen.length || chosen.some(row => row.value === null)}
          onClick={() => onApply(target, new Map(chosen.map(row => [row.key, row.value!])))}>
          <Icon name="check" />Use {chosen.length} {chosen.length === 1 ? 'value' : 'values'}{replaced ? `, replace ${replaced}` : ''}</button>
      </> : <>
        <button type="button" className="audit-button audit-button-secondary" onClick={onClose}>Enter by hand</button>
        {photo && <button type="button" className="audit-button" disabled={progress !== null} onClick={() => { void read() }}><Icon name="scan" />Read label</button>}
      </>}
    </footer>
  </dialog>
}
