import { useEffect, useState, type ReactNode } from 'react'
import { parseLayoutDocument, type LayoutDocument, type LayoutRepository } from '../../layout/layoutDocument'
import { canModel } from '../../model3d/canModel'
import { Icon } from '../Icon'
import { useExterior } from './ModelPreview'

type SavedLayout = { status: 'loading' | 'error' | 'none' } | { status: 'ready'; layout: LayoutDocument }

/** Reads the saved layout for a property-specific preview. Nothing here edits or repairs it. */
export function useSavedLayout(repository: object, jobId: string): SavedLayout {
  const [read, setRead] = useState<SavedLayout>({ status: 'loading' })
  useEffect(() => {
    let active = true
    setRead({ status: 'loading' })
    const source = repository as Partial<LayoutRepository>
    void (async () => {
      const saved = source.getLayout ? await source.getLayout(jobId) : null
      const layout = saved === null ? null : parseLayoutDocument(saved)
      if (active) setRead(layout && layout.jobId === jobId && layout.project.floors.length ? { status: 'ready', layout } : { status: 'none' })
    })().catch(error => {
      if (!active) return
      console.warn('Unable to read the saved layout for a preview.', error)
      setRead({ status: 'error' })
    })
    return () => { active = false }
  }, [repository, jobId])
  return read
}

export function ExteriorImage({ layout, alt = 'Three-quarter exterior view of this home from its saved layout' }: { layout: LayoutDocument; alt?: string }) {
  const image = useExterior(layout)
  return image && image !== 'error' ? <img className="audit-model-image" src={image} alt={alt} draggable={false} /> :
    <span className="audit-model-image audit-floor-message" role="status">{image === 'error' ? 'Exterior preview unavailable' : 'Rendering exterior…'}</span>
}

/** The actual home when a footprint is saved, otherwise a plain statement of what is missing. */
export function HomePreview({ read, children, empty = 'Draw a footprint in Home Layout to see this home here. Every field works without it.' }: {
  read: SavedLayout; children?: ReactNode; empty?: string
}) {
  const modeled = read.status === 'ready' && canModel(read.layout.project)
  return <figure className="audit-home-preview" data-state={modeled ? 'ready' : read.status === 'ready' ? 'partial' : read.status}>
    {modeled ? <><span className="audit-source-chip"><Icon name="layout" />From Home Layout</span><ExteriorImage layout={read.layout} /></> :
      <div className="audit-home-preview-empty"><Icon name="home" />
        <p role={read.status === 'error' ? 'alert' : undefined}>{read.status === 'loading' ? 'Reading saved Home Layout…' :
          read.status === 'error' ? 'The saved Home Layout could not be read.' : empty}</p></div>}
    {children && <figcaption>{children}</figcaption>}
  </figure>
}
