import { answered, valueOf } from '../../domain/audit/fields'
import { insulationSchema, type AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { RecordRequirement } from '../DesignSystem'
import { Icon } from '../Icon'
import { QuickMeasure } from '../fields/QuickMeasure'
import { formatMeasurement } from '../fields/measurementFormatting'
import { MaterialField, materialName } from '../fields/IllustratedChoice'
import { materialSwatch } from '../illustrations'
import type { AtticSession } from './AtticSession'

type Ceiling = AuditJob['envelope']['ceilings'][number]
const provenance = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })

export function framingSummary(ceiling: Pick<Ceiling, 'framing'>) {
  const { type, nominalSize, depth, spacing } = ceiling.framing
  const size = catalogs.framingSizes.find(option => option.code === valueOf(nominalSize))
  const exact = valueOf(depth), apart = valueOf(spacing)
  const unitName = exact?.unit === 'ft' ? '′' : '″'
  return [
    [size && size.code !== 'other' ? size.label : exact && exact.kind !== 'range' ? `${formatMeasurement(exact.value, 'length')}${unitName}` : null,
      catalogs.framingTypes.find(option => option.code === valueOf(type))?.label.toLowerCase()].filter(Boolean).join(' ') || null,
    apart && apart.kind !== 'range' ? `${formatMeasurement(apart.value, 'length')}″ o.c.` : null,
  ].filter(Boolean).join(' · ') || null
}

export function InsulationAreaCard({ ceiling, title, open, toggle, session, edit }: {
  ceiling: Ceiling; title: string; open: boolean; toggle: () => void; session: AtticSession; edit: () => void
}) {
  const path = `/envelope/ceilings/${encodeURIComponent(ceiling.id)}`
  const layer = ceiling.insulation[0]
  const layered = ceiling.insulation.length > 1
  const change = (mutate: (record: Ceiling) => void) => session.edit(job => {
    const record = job.envelope.ceilings.find(item => item.id === ceiling.id)
    if (!record) throw new Error('This insulation area was removed. Review the latest audit.')
    mutate(record)
  })
  const firstLayer = (record: Ceiling) => {
    if (!record.insulation.length) record.insulation.push({ ...insulationSchema.create(), id: crypto.randomUUID() })
    return record.insulation[0]
  }
  const area = valueOf(ceiling.area), thickness = layer && valueOf(layer.thickness), rValue = layer && valueOf(layer.rValue)
  const material = layer && valueOf(layer.material)
  const swatch = materialSwatch(material)
  const facts = [
    area ? area.kind === 'range' ? `${formatMeasurement(area.lower, 'area')}–${formatMeasurement(area.upper, 'area')} ft²` : `${formatMeasurement(area.value, 'area')} ft²` : 'Area not entered',
    `${materialName(catalogs.insulationTypes, material) ?? 'Insulation not recorded'}${layered ? ` · ${ceiling.insulation.length} layers` : ''}`,
    thickness && thickness.kind !== 'range' ? `${formatMeasurement(thickness.value, 'length')}″` : null,
    rValue && rValue.kind !== 'range' ? `R-${formatMeasurement(rValue.value, 'rValue')}` : null,
    framingSummary(ceiling),
  ].filter(Boolean)
  return <section className="audit-insulation-area" data-open={open} aria-label={title}>
    <div className="audit-insulation-heading">
      <button type="button" className="audit-insulation-toggle" aria-expanded={open} onClick={toggle}>
        {!open && swatch && <img src={swatch} alt="" />}
        <span><strong>{title}</strong>{!open && <small>{facts.join(' · ')}</small>}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      <RecordRequirement path={path} />
      <button type="button" className="audit-button audit-button-secondary audit-insulation-edit" data-review-record={path} onClick={edit}>
        <Icon name="edit" />Details</button>
    </div>
    {open && (layered ? <p className="audit-attic-muted">{facts.join(' · ')}. This area has several saved layers; open Details to edit each one.</p> : <>
      <MaterialField value={layer?.material ?? { state: 'unanswered' }} label="Insulation"
        onChange={field => change(record => { firstLayer(record).material = field })} />
      <div className="audit-insulation-quick">
        <QuickMeasure label="Depth" suffix="in" step={1} value={layer?.thickness ?? { state: 'unanswered' }}
          onCommit={value => change(record => { firstLayer(record).thickness = value === null ? { state: 'unanswered' } : answered({ kind: 'exact', value, unit: 'in' }, provenance()) })} />
        <QuickMeasure label="Area" suffix="ft²" value={ceiling.area}
          onCommit={value => change(record => { record.area = value === null ? { state: 'unanswered' } : answered({ kind: 'exact', value, unit: 'sq_ft' }, provenance()) })} />
        <dl className="audit-insulation-facts">
          <div><dt>R-value</dt><dd>{rValue && rValue.kind !== 'range' ? `R-${formatMeasurement(rValue.value, 'rValue')}` : 'Not entered'}</dd></div>
          <div><dt>Framing</dt><dd>{framingSummary(ceiling) ?? 'Not entered'}</dd></div>
          {layer && valueOf(layer.condition) && <div><dt>Condition</dt><dd>{valueOf(layer.condition)}</dd></div>}
        </dl>
      </div>
    </>)}
  </section>
}
