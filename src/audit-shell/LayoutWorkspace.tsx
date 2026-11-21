import { useEffect, useRef, useState } from 'react'
import { parseLayoutDocument, type LayoutDocument, type LayoutRepository } from '../layout/layoutDocument'
import type { FloorData } from '../types'
import { Icon } from './Icon'
import { ModalHeading, PanelHeading } from './DesignSystem'
import { useEditingDialog } from './useEditingDialog'
import { FloorPreviewRenderer } from './layout-preview/previewRenderer'
import './layout-preview/layout-overview.css'

type LayoutRead = { status: 'loading' | 'error' } | { status: 'ready'; layout: LayoutDocument | null }

function EnlargedFloor({ name, url, close }: { name: string; url: string; close: () => void }) {
  const dialog = useEditingDialog(false)
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-floor-dialog"
    aria-labelledby="audit-floor-title" onCancel={event => { event.preventDefault(); close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-floor-title" title={name} icon="layout" subtitle="Saved floorplan" />
      <button type="button" className="audit-attic-modal-close" aria-label="Close preview" onClick={close}><Icon name="close" /></button>
    </header>
    <div className="audit-floor-enlarged"><img src={url} alt={`Floorplan of ${name}`} /></div>
    <footer className="audit-attic-modal-footer"><button type="button" className="audit-button" onClick={close}>Close</button></footer>
  </dialog>
}

function FloorTile({ layout, floor, renderer, enlarge }: {
  layout: LayoutDocument; floor: FloorData; renderer: FloorPreviewRenderer;
  enlarge: (floor: { name: string; url: string }) => void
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
    void renderer.render(layout, floor.id).then(blob => {
      if (!active) return
      url = URL.createObjectURL(blob)
      setResult({ url })
    }).catch(error => {
      if (!active) return
      console.warn('Unable to load floor preview.', error)
      setResult('error')
    })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [attempt, visible, renderer, layout, floor.id])
  return <article className="audit-floor-tile" ref={card}>
    {result && result !== 'error' ? <button type="button" className="audit-floor-open" aria-label={`Enlarge ${name}`}
      onClick={() => enlarge({ name, url: result.url })}>
      <span className="audit-floor-name">{name}<Icon name="maximize" /></span>
      <img className="audit-floor-image" src={result.url} alt="" draggable={false} onError={() => {
        renderer.invalidate(layout, floor.id)
        setResult('error')
      }} />
    </button> : <>
      <h3 className="audit-floor-name">{name}</h3>
      <div className="audit-floor-image audit-floor-message">{result === 'error' ?
        <><p role="status">Preview unavailable.</p><button type="button" className="audit-button audit-button-secondary"
          onClick={() => { setResult(null); retry(value => value + 1) }}>Retry preview</button></> : 'Loading floor preview…'}</div>
    </>}
  </article>
}

function Floors({ layout }: { layout: LayoutDocument }) {
  const [renderer, setRenderer] = useState<FloorPreviewRenderer | null>(null)
  const [enlarged, setEnlarged] = useState<{ name: string; url: string } | null>(null)
  useEffect(() => {
    const instance = new FloorPreviewRenderer()
    setRenderer(instance)
    return () => instance.dispose()
  }, [])
  return <>
    <div className="audit-floor-grid">{renderer && layout.project.floors.map(floor =>
      <FloorTile key={floor.id} layout={layout} floor={floor} renderer={renderer} enlarge={setEnlarged} />)}</div>
    {enlarged && <EnlargedFloor {...enlarged} close={() => setEnlarged(null)} />}
  </>
}

export function LayoutWorkspace({ jobId, repository, onOpen, opening }: {
  jobId: string; repository: Partial<LayoutRepository>; onOpen: () => void; opening: boolean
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
        if (active && request === sequence) setRead(previous => previous.status === 'ready' &&
          previous.layout?.id === layout?.id && previous.layout?.revision === layout?.revision ? previous : { status: 'ready', layout })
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
  const count = layout?.project.floors.length ?? 0
  return <section className="audit-layout-overview" aria-label="Home Layout overview">
    <div className="audit-layout-heading"><PanelHeading icon="layout" title="Home Layout">
      {count ? <span>{count} saved {count === 1 ? 'level' : 'levels'}</span> : undefined}
    </PanelHeading></div>
    <div className="audit-layout-previews audit-info-body" tabIndex={0} role="region" aria-label="Saved floorplans">
      {jobId === 'preview' ? <div className="audit-layout-empty"><h3>Choose a saved job first</h3></div> :
        read.status === 'loading' ? <p role="status">Loading saved Home Layout…</p> :
        read.status === 'error' ? <div className="audit-layout-empty"><h3 role="alert">Home Layout could not be loaded</h3>
          <button type="button" className="audit-button audit-button-secondary"
            onClick={() => { setRead({ status: 'loading' }); retry(value => value + 1) }}>Retry loading</button></div> :
        layout && count ? <Floors key={JSON.stringify([layout.id, layout.revision])} layout={layout} /> :
        <div className="audit-layout-empty"><span className="audit-icon-tile"><Icon name="layout" /></span>
          <h3>{layout ? 'No Saved Levels' : 'No Home Layout Yet'}</h3>
          <p>{layout ? 'Add a level in Home Layout to see its floorplan here.' : 'Create a layout to view individual floorplans for this property.'}</p>
        </div>}
    </div>
    <div className="audit-layout-actions">
      <button type="button" className="audit-button" disabled={jobId === 'preview' || opening} onClick={onOpen}>
        <Icon name="layout" />Open Home Layout
      </button>
      <button type="button" className="audit-button audit-button-secondary" disabled>
        <Icon name="scan" /><span>Scan Paper Layout<small>Coming later</small></span>
      </button>
    </div>
  </section>
}
