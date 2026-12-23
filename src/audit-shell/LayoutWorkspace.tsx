import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { parseLayoutDocument, type LayoutDocument, type LayoutRepository } from '../layout/layoutDocument'
import type { FloorData } from '../types'
import type { AuditJob } from '../domain/audit/model'
import { zoneOverlays, type ZoneOverlay } from '../domain/hvac/zones'
import { Icon } from './Icon'
import { ModalHeading, PanelHeading } from './DesignSystem'
import { useEditingDialog } from './useEditingDialog'
import { canModel } from '../model3d/canModel'
import { ExteriorImage } from './layout-preview/HomePreview'
import { LayoutDetails } from './LayoutDetails'
import { calculateProjectDetailsReport } from '../utils/calculations'
import { sortFloorsByPresetOrder } from '../constants/floors'
import { formatMeasurement } from './fields/measurementFormatting'
import { FloorPreviewRenderer } from './layout-preview/previewRenderer'
import { SubsectionNavigation } from './SubsectionNavigation'
import { AttachmentContext } from './attachments/AttachmentContext'
import './layout-preview/layout-overview.css'

type Zones = AuditJob['hvacZones']
type LayoutRead = { status: 'loading' | 'error' } | { status: 'ready'; layout: LayoutDocument | null; zones: Zones }
const layoutTabs = [
  { id: 'overview', navLabel: 'Overview', icon: 'layout' },
  { id: 'levels', navLabel: 'Levels', icon: 'envelope' },
  { id: 'dimensions', navLabel: 'Dimensions', icon: 'dimensions' },
  { id: 'openings', navLabel: 'Openings', icon: 'door' },
] as const
type LayoutTab = typeof layoutTabs[number]['id']
const areaLabel = (value: number) => `${formatMeasurement(value, 'area')} ft²`

function EnlargedFloor({ layout, zones, renderer, floorId, navigate, close }: {
  layout: LayoutDocument
  zones: Zones
  renderer: FloorPreviewRenderer
  floorId: string
  navigate: (nextFloorId: string) => void
  close: () => void
}) {
  const dialog = useEditingDialog(false)
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<{ url: string } | 'error' | null>(null)
  const floors = useMemo(() => sortFloorsByPresetOrder(layout.project.floors), [layout])
  const index = floors.findIndex(floor => floor.id === floorId)
  const currentIndex = index < 0 ? 0 : index
  const current = floors[currentIndex]
  const name = current?.name || 'Unnamed level'
  useEffect(() => {
    if (!current) return
    let active = true
    let url: string | undefined
    setResult(null)
    void renderer.render(layout, current.id, zoneOverlays(zones, layout.project, current.id)).then(blob => {
      if (!active) return
      url = URL.createObjectURL(blob)
      setResult({ url })
    }).catch(error => {
      if (!active) return
      console.warn('Unable to load enlarged floor preview.', error)
      setResult('error')
    })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [attempt, current?.id, layout, renderer, zones])

  const previousFloor = currentIndex > 0 ? floors[currentIndex - 1] : null
  const nextFloor = currentIndex < floors.length - 1 ? floors[currentIndex + 1] : null

  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-floor-dialog"
    aria-labelledby="audit-floor-title" onCancel={event => { event.preventDefault(); close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-floor-title" title={name} icon="layout" subtitle="Saved floorplan" />
      <button type="button" className="audit-attic-modal-close" aria-label="Close preview" onClick={close}><Icon name="close" /></button>
    </header>
    <div className="audit-floor-enlarged">
      {result && result !== 'error' ? <img src={result.url} alt={`Floorplan of ${name}`} /> :
        <div className="audit-floor-message">
          {result === 'error' ? <><p role="status">Preview unavailable.</p><button type="button" className="audit-button audit-button-secondary"
            onClick={() => { renderer.invalidate(layout, current.id, zoneOverlays(zones, layout.project, current.id)); setResult(null); retry(value => value + 1) }}>Retry preview</button></> :
            <p role="status">Loading floor preview…</p>}
        </div>}
    </div>
    <footer className="audit-attic-modal-footer audit-floor-dialog-footer">
      <div className="audit-floor-dialog-pager" role="group" aria-label="Saved floor navigation">
        <button type="button" className="audit-button audit-button-secondary" aria-label="Previous saved floor"
          disabled={!previousFloor} onClick={() => previousFloor && navigate(previousFloor.id)}><Icon name="previous" /><span>Previous</span></button>
        <span className="audit-floor-dialog-position" aria-live="polite" aria-atomic>{`${currentIndex + 1} of ${floors.length}`}</span>
        <button type="button" className="audit-button audit-button-secondary" aria-label="Next saved floor"
          disabled={!nextFloor} onClick={() => nextFloor && navigate(nextFloor.id)}><span>Next</span><Icon name="next" /></button>
      </div>
      <button type="button" className="audit-button audit-floor-dialog-close" onClick={close}>Close</button>
    </footer>
  </dialog>
}

function FloorTile({ layout, zones, floor, area, renderer, enlarge }: {
  layout: LayoutDocument; zones: Zones; floor: FloorData; area?: number; renderer: FloorPreviewRenderer;
  enlarge: (floorId: string) => void
}) {
  const card = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<{ url: string } | 'error' | null>(null)
  const name = floor.name || 'Unnamed level'
  useEffect(() => {
    if (!card.current || visible) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(true)
    }, { rootMargin: '150px' })
    observer.observe(card.current)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    if (!visible) return
    let active = true
    let url: string | undefined
    const overlays: ZoneOverlay[] = zoneOverlays(zones, layout.project, floor.id)
    void renderer.render(layout, floor.id, overlays).then(blob => {
      if (!active) return
      url = URL.createObjectURL(blob)
      setResult({ url })
    }).catch(error => {
      if (!active) return
      console.warn('Unable to load floor preview.', error)
      setResult('error')
    })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [attempt, visible, renderer, layout, floor.id, zones])
  const size = area !== undefined && <span className="audit-area-chip">{areaLabel(area)}</span>
  return <article className="audit-floor-tile" ref={card}>
    {result && result !== 'error' ? <button type="button" className="audit-floor-open" aria-label={`Enlarge ${name}`}
      onClick={() => enlarge(floor.id)}>
      <span className="audit-floor-name"><span>{name}</span>{size}</span>
      <img className="audit-floor-image" src={result.url} alt="" draggable={false} onError={() => {
        renderer.invalidate(layout, floor.id, zoneOverlays(zones, layout.project, floor.id))
        setResult('error')
      }} />
    </button> : <>
      <h3 className="audit-floor-name"><span>{name}</span>{size}</h3>
      <div className="audit-floor-image audit-floor-message">{result === 'error' ?
        <><p role="status">Preview unavailable.</p><button type="button" className="audit-button audit-button-secondary"
          onClick={() => { setResult(null); retry(value => value + 1) }}>Retry preview</button></> : 'Loading floor preview…'}</div>
    </>}
  </article>
}

function Floors({ layout, zones }: { layout: LayoutDocument; zones: Zones }) {
  const [renderer, setRenderer] = useState<FloorPreviewRenderer | null>(null)
  const [enlargedFloorId, setEnlargedFloorId] = useState<string | null>(null)
  const floors = useMemo(() => sortFloorsByPresetOrder(layout.project.floors), [layout])
  const areas = useMemo(() => new Map(calculateProjectDetailsReport(layout.project).floorBreakdown.map(item => [item.floorId, item.totalAreaFt2])), [layout])
  useEffect(() => {
    const instance = new FloorPreviewRenderer()
    setRenderer(instance)
    return () => instance.dispose()
  }, [])
  return <>
    <div className="audit-floor-grid">
      {renderer && floors.map(floor =>
        <FloorTile key={floor.id} layout={layout} zones={zones} floor={floor} area={areas.get(floor.id)} renderer={renderer} enlarge={setEnlargedFloorId} />)}
    </div>
    {renderer && enlargedFloorId && <EnlargedFloor layout={layout} zones={zones} renderer={renderer}
      floorId={enlargedFloorId} navigate={setEnlargedFloorId} close={() => setEnlargedFloorId(null)} />}
  </>
}

export function LayoutWorkspace({ jobId, repository, onOpen, opening }: {
  jobId: string; repository: Partial<LayoutRepository> & { get?: (id: string) => Promise<AuditJob | null> }; onOpen: (view?: '3d') => void; opening: boolean
}) {
  const [read, setRead] = useState<LayoutRead>({ status: 'loading' })
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (jobId === 'preview') return
    let active = true
    let sequence = 0
    const load = async () => {
      const request = ++sequence
      try {
        if (!repository.getLayout) throw new Error('This repository does not support saved layouts.')
        const saved = await repository.getLayout(jobId)
        const layout = saved === null ? null : parseLayoutDocument(saved)
        if (layout && layout.jobId !== jobId) throw new Error('The saved layout belongs to another job.')
        // Zones are optional context for the previews; the floorplans still render without them.
        const zones = layout ? (await repository.get?.(jobId).catch(() => null))?.hvacZones ?? [] : []
        if (active && request === sequence) setRead(previous => previous.status === 'ready' &&
          previous.layout?.id === layout?.id && previous.layout?.revision === layout?.revision &&
          JSON.stringify(previous.zones) === JSON.stringify(zones) ? previous : { status: 'ready', layout, zones })
      } catch (error) {
        if (active && request === sequence) {
          console.warn('Unable to read saved Home Layout.', error)
          setRead({ status: 'error' })
        }
      }
    }
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void load() }
    void load()
    window.addEventListener('pageshow', onPageShow)
    return () => { active = false; window.removeEventListener('pageshow', onPageShow) }
  }, [attempt, jobId, repository])
  const layout = read.status === 'ready' ? read.layout : null
  const openModel = layout && canModel(layout.project) ? () => onOpen('3d') : null
  const count = layout?.project.floors.length ?? 0
  const attachments = useContext(AttachmentContext)
  const registerFloors = attachments?.floors
  useEffect(() => {
    registerFloors?.(layout?.project.floors.map(floor => ({
      id: `floor:${floor.id}`, floorId: floor.id, navLabel: floor.name || 'Unnamed level',
    })) ?? [])
  }, [registerFloors, layout])
  const [tab, setTab] = useState<LayoutTab>('overview')
  const conditioned = useMemo(() => layout ? calculateProjectDetailsReport(layout.project).totals.totalSqFt : 0, [layout])
  const zones = read.status === 'ready' ? read.zones : []
  const openLayout = <button type="button" className="audit-button" disabled={jobId === 'preview' || opening} onClick={() => onOpen()}>
    <Icon name="layout" />Open Home Layout</button>
  const scanPaper = <button type="button" className="audit-button audit-button-secondary" disabled>
    <Icon name="scan" /><span>Scan Paper Layout<small>Coming later</small></span></button>
  const message = jobId === 'preview' ? <div className="audit-layout-empty"><h3>Choose a saved job first</h3></div> :
    read.status === 'loading' ? <p role="status">Loading saved Home Layout…</p> :
    read.status === 'error' ? <div className="audit-layout-empty"><h3 role="alert">Home Layout could not be loaded</h3>
      <button type="button" className="audit-button audit-button-secondary"
        onClick={() => { setRead({ status: 'loading' }); retry(value => value + 1) }}>Retry loading</button></div> :
    !layout || !count ? <div className="audit-layout-empty"><span className="audit-icon-tile"><Icon name="layout" /></span>
      <h3>{layout ? 'No Saved Levels' : 'No Home Layout Yet'}</h3>
      <p>{layout ? 'Add a level in Home Layout to see its floorplan here.' : 'Create a layout to view individual floorplans for this property.'}</p>
    </div> : null
  const overview = <section className="audit-layout-overview" aria-label="Home Layout overview" data-empty={message ? true : undefined}>
    {message && <>{message}<div className="audit-layout-actions">{openLayout}
      <button type="button" className="audit-button" disabled><Icon name="cube" />Open 3D Model</button>{scanPaper}</div></>}
    {!message && layout && <>
      <div className="audit-layout-hero">
        {openModel ? <button type="button" className="audit-model-open" onClick={openModel} disabled={opening} aria-label="View exterior in 3D">
          <ExteriorImage layout={layout} /></button> :
          <div className="audit-layout-empty"><Icon name="cube" /><p>Add a rectangle or close a wall loop to build the 3D model.</p></div>}
        <p className="audit-layout-area"><strong>{areaLabel(conditioned)}</strong><span>Conditioned</span></p>
        <button type="button" className="audit-button" disabled={!openModel || opening} onClick={openModel ?? undefined}>
          <Icon name="cube" />Open 3D Model</button>
      </div>
      <div className="audit-layout-levels">
        <h2>{count} {count === 1 ? 'Level' : 'Levels'}</h2>
        <div className={`audit-layout-previews${attachments ? '' : ' audit-info-body'}`} tabIndex={0} role="region" aria-label="Saved floorplans">
          <Floors key={JSON.stringify([layout.id, layout.revision, zones])} layout={layout} zones={zones} />
        </div>
        <div className="audit-layout-actions">{openLayout}{scanPaper}</div>
      </div>
    </>}
  </section>
  const active = layoutTabs.find(item => item.id === tab) ?? layoutTabs[0]
  return attachments ? <section className="audit-job-information audit-contextual-workspace audit-layout-context">
    <SubsectionNavigation contextual items={layoutTabs} selected={tab} onSelect={setTab} panelId="audit-layout-panel" label="Layout subsections" />
    <div id="audit-layout-panel" className={`audit-info-body audit-layout-panel${tab === 'overview' ? '' : ' audit-scroll-region'}`} role="tabpanel"
      aria-labelledby={`audit-layout-panel-tab-${tab}`} tabIndex={0}>
      {tab === 'overview' ? overview : <>
        <PanelHeading icon={active.icon} title={active.navLabel}><span className="audit-source-chip"><Icon name="layout" />From Home Layout</span></PanelHeading>
        {message ?? (layout && <LayoutDetails project={layout.project} view={tab} />)}
      </>}
    </div>
  </section> : overview
}
