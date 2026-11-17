import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { auditSections, parseAuditRoute, routeTitle, workspaceHref } from './routes'
import type { AuditRoute, SectionId } from './routes'
import { useAuditViewport } from './useAuditViewport'
import type { AuditJob } from '../domain/audit/model'
import type { AuditRepository } from '../repositories/AuditRepository'
import { RecentJobs } from './jobs/RecentJobs'
import { NewJob } from './jobs/NewJob'
import { JobRecord } from './jobs/JobRecord'
import { JobContext } from './jobs/JobContext'
import type { ReadState } from './jobs/useAuditRead'
import { Dashboard } from './Dashboard'
import { LayoutWorkspace } from './LayoutWorkspace'
import { useSidebarPreference } from './useSidebarPreference'
import { useJobSession } from './job-info/useJobSession'
import { JobInformation } from './job-info/JobInformation'
import { BuildingInformation } from './building/BuildingInformation'
import { EnvelopeInformation } from './envelope/EnvelopeInformation'
import { useAtticSession } from './envelope/useAtticSession'
import { MechanicalInformation } from './mechanical/MechanicalInformation'
import type { FieldOwnershipResolver } from '../domain/audit/fieldOwnership'
import { mapHref, parseLayoutReturn, RETURN_KEY } from '../layout/navigation'

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

const getHash = () => window.location.hash

function NavigationLink({ href, active, icon, title }: {
  href: string; active: boolean; icon: IconName; title: string
}) {
  return <a className="audit-nav-link" href={href} aria-label={title} title={title} aria-current={active ? 'page' : undefined}>
    <Icon name={icon} /><span>{title}</span>
  </a>
}

function PreviewNote({ children }: { children: React.ReactNode }) {
  return <div className="audit-preview-note"><span className="audit-preview-label">Preview</span><p>{children}</p></div>
}

const sectionTopics: Record<SectionId, readonly string[]> = {
  job: ['Customer & property', 'Visit details', 'Job notes'],
  building: ['Home characteristics', 'Occupancy', 'Utility context'],
  envelope: ['Attics & Ceilings', 'Walls', 'Windows & Doors', 'Floors', 'Foundations'],
  'hvac-dhw': ['Heating & cooling', 'Distribution', 'Domestic hot water'],
  testing: ['Diagnostic measurements', 'Test conditions', 'Field observations'],
  layout: ['Standalone map', 'Manual save & load', 'Future workflow'],
  review: ['Section overview', 'Unresolved observations', 'Review notes'],
}

function SectionPlaceholder({ sectionId, jobId }: { sectionId: SectionId; jobId: string }) {
  const index = auditSections.findIndex(({ id }) => id === sectionId)
  const section = auditSections[index]
  const next = auditSections[index + 1]
  const previous = auditSections[index - 1]
  return <>
    {sectionId === 'layout' ? <LayoutWorkspace jobId={jobId} /> : <>
    <PreviewNote>This section is a placeholder. Audit fields, validation, and saving are not connected.</PreviewNote>
    <section className="audit-placeholder">
      <span className="audit-icon-tile audit-icon-tile-large"><Icon name={section.id} /></span>
      <span className="audit-eyebrow">Planned workspace</span>
      <h2>{section.title === 'Review Audit' ? 'Audit review' : section.title} will live here</h2>
      <p>{section.description} This phase establishes the workspace only.</p>
      <ul className="audit-topic-list" aria-label="Planned areas">
        {sectionTopics[sectionId].map((topic) => <li key={topic}>{topic}</li>)}
      </ul>
    </section>
    </>}
    <nav className="audit-section-pager" aria-label="Section navigation">
      <a className="audit-button audit-button-secondary"
        href={workspaceHref(jobId, previous?.id)}>{previous ? previous.title : 'Job Dashboard'}</a>
      {next && <a className="audit-button audit-button-secondary" href={workspaceHref(jobId, next.id)}>
        {next.title}<Icon name="arrow" /></a>}
    </nav>
  </>
}

function RouteContent({ route, repository, jobState, onRetry, recordsVersion }: {
  route: AuditRoute; repository: AuditRepository; jobState: ReadState<AuditJob | null>; onRetry: () => void; recordsVersion: number
}) {
  if ((route.page === 'dashboard' || route.page === 'section') && route.jobId !== 'preview') {
    return <JobRecord state={jobState} onRetry={onRetry}>
      {(job) => route.page === 'dashboard'
        ? <Dashboard jobId={job.id} />
        : <SectionPlaceholder jobId={job.id} sectionId={route.section} />}
    </JobRecord>
  }
  switch (route.page) {
    case 'recent': return <RecentJobs key={recordsVersion} repository={repository} />
    case 'dashboard': return <Dashboard jobId={route.jobId} />
    case 'section': return <SectionPlaceholder jobId={route.jobId} sectionId={route.section} />
    case 'new': return null
    case 'not-found': return <section className="audit-placeholder">
      <h2>This audit page does not exist</h2>
      <p>The address is invalid or refers to a section that is not available.</p>
      <a className="audit-button" href="#/">Back to Recent Jobs <Icon name="arrow" /></a>
    </section>
  }
}

export function AuditShell({ repository, resolveOwnership }: { repository: AuditRepository; resolveOwnership?: FieldOwnershipResolver }) {
  const hash = useSyncExternalStore(subscribeToHash, getHash)
  const route = parseAuditRoute(hash)
  const title = routeTitle(route)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const sidebar = useSidebarPreference()
  const menuButton = useRef<HTMLButtonElement>(null)
  const [createdVersion, setCreatedVersion] = useState(0)
  const [creationState, setCreationState] = useState<'idle' | 'saving' | 'error' | 'saved'>('idle')
  const [openingLayout, setOpeningLayout] = useState(false)
  const [layoutError, setLayoutError] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  useAuditViewport(shell)
  const hasWorkspace = route.page === 'dashboard' || route.page === 'section'
  const jobId = hasWorkspace ? route.jobId : 'preview'
  const activeJobId = hasWorkspace && jobId !== 'preview' ? jobId : null
  const onJobSaved = useCallback(() => setCreatedVersion((value) => value + 1), [])
  const { session, snapshot, refresh: refreshJob, unsaved, flushAll } = useJobSession(repository, activeJobId, hash, onJobSaved, resolveOwnership)
  const editingEnvelope = route.page === 'section' && route.section === 'envelope' && activeJobId !== null
  const editingMechanical = route.page === 'section' && route.section === 'hvac-dhw' && activeJobId !== null
  const attic = useAtticSession(repository, activeJobId, editingEnvelope || editingMechanical,
    () => { refreshJob(); onJobSaved() })
  const jobState = snapshot.read
  const loadedJobId = snapshot.base?.id
  const currentSection = route.page === 'section' ? route.section : undefined
  const editingJob = route.page === 'section' && route.section === 'job' && session !== null && snapshot.base !== null &&
    !(jobState.status === 'ready' && jobState.data === null && snapshot.dirty.length === 0)
  const editingBuilding = route.page === 'section' && route.section === 'building' && session !== null && snapshot.base !== null &&
    !(jobState.status === 'ready' && jobState.data === null && snapshot.dirty.length === 0)
  const editingForm = editingJob || editingBuilding || (editingEnvelope || editingMechanical) && attic.session !== null
  const attention = unsaved.find((value) => value !== session || !editingForm)
  const atticAttention = attic.unsaved.find(value => value !== attic.session || !editingEnvelope)
  const openLayout = async () => {
    if (openingLayout) return
    if (!activeJobId || jobState.status !== 'ready' || !jobState.data || jobState.data.id !== activeJobId) {
      setLayoutError('Load a valid audit job before opening Layout.')
      return
    }
    setOpeningLayout(true)
    setLayoutError(null)
    try {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      await flushAll()
      await attic.flushAll()
      const current = await repository.get(activeJobId)
      if (!current) throw new Error('This job was deleted. No map was opened.')
      if (window.location.hash !== hash) throw new Error('The audit location changed. Open Layout again from the current job.')
      const context = parseLayoutReturn({
        jobId: activeJobId, section: route.page === 'section' ? route.section : undefined,
        subsection: session?.getSnapshot().section,
        buildingSubsection: editingBuilding ? session?.getSnapshot().buildingSection : undefined,
        scrollTop: (editingForm ? document.querySelector('.audit-info-body') : workspace.current)?.scrollTop ?? 0,
      })
      sessionStorage.setItem(RETURN_KEY, JSON.stringify(context))
      window.location.assign(mapHref(activeJobId))
    } catch (error) {
      setLayoutError(error instanceof Error ? error.message : 'Unable to save and open Layout. Your audit remains open.')
      setOpeningLayout(false)
    }
  }

  useEffect(() => {
    if (openingLayout || !session || !loadedJobId || loadedJobId !== activeJobId) return
    try {
      const raw = sessionStorage.getItem(RETURN_KEY)
      if (!raw) return
      const context = parseLayoutReturn(JSON.parse(raw))
      const section = currentSection
      if (context.jobId !== activeJobId || context.section !== section) return
      if (context.subsection) session.selectSection(context.subsection)
      if (context.buildingSubsection) session.selectBuildingSection(context.buildingSubsection)
      sessionStorage.removeItem(RETURN_KEY)
      requestAnimationFrame(() => {
        const panel = section === 'job' || section === 'building' ? document.querySelector('.audit-info-body') : workspace.current
        if (panel) panel.scrollTop = context.scrollTop
      })
    } catch (error) {
      setLayoutError(error instanceof Error ? error.message : 'Unable to restore the prior audit position.')
    }
  }, [session, loadedJobId, activeJobId, currentSection, hash, openingLayout])

  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) { setOpeningLayout(false); refreshJob() }
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [refreshJob])

  useEffect(() => {
    const query = window.matchMedia('(min-width: 601px)')
    const closePhoneNavigation = () => {
      if (query.matches) {
        setNavigationOpen(false)
        if (document.activeElement === menuButton.current) heading.current?.focus({ preventScroll: true })
      }
    }
    query.addEventListener('change', closePhoneNavigation)
    return () => query.removeEventListener('change', closePhoneNavigation)
  }, [])

  useEffect(() => {
    document.title = `${title} | Home Audit`
    setNavigationOpen(false)
    if (route.page === 'new' || route.page === 'section') setCreationState((state) => state === 'saved' ? 'idle' : state)
    heading.current?.focus({ preventScroll: true })
    workspace.current?.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [hash, title, route.page])

  return <div className="audit-shell" ref={shell} data-job-workspace={hasWorkspace} data-sidebar-collapsed={sidebar.collapsed}
    onClickCapture={(event) => {
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      const href = anchor?.getAttribute('href')
      if (attic.session && attic.snapshot?.dirty && href?.startsWith('#/') &&
          href !== window.location.hash && href !== workspaceHref(activeJobId ?? '', 'layout')) {
        event.preventDefault()
        void attic.session.flush().then(() => { window.location.hash = href }).catch(() => {
          setLayoutError('Attic changes are not saved. Correct the entry or retry before leaving.')
        })
        return
      }
      if (activeJobId && anchor?.getAttribute('href') === workspaceHref(activeJobId, 'layout')) {
        event.preventDefault()
        void openLayout()
      }
    }}
    onKeyDown={(event) => {
      if (openingLayout) { event.preventDefault(); return }
      if (event.key === 'Escape' && navigationOpen) {
        setNavigationOpen(false)
        menuButton.current?.focus()
      }
    }}>
    <a className="audit-skip-link" href="#audit-content" onClick={(event) => {
      event.preventDefault()
      setNavigationOpen(false)
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
    }}>Skip to content</a>
    <header className="audit-header">
      <a className="audit-brand" href="#/" aria-label="Home Audit, Recent Jobs">
        <span className="audit-brand-mark"><Icon name="home" /></span>
        <span><strong>HOME AUDIT</strong><span className="audit-brand-subtitle">Field workspace</span></span>
      </a>
      <span className="audit-shell-badge">Local audit workspace</span>
      {hasWorkspace && <button ref={menuButton} className="audit-menu-button" type="button" aria-controls="audit-navigation"
        aria-label={navigationOpen ? 'Close navigation' : 'Navigation'}
        aria-expanded={navigationOpen} onClick={() => setNavigationOpen(!navigationOpen)}>
        <Icon name="menu" />{navigationOpen ? 'Close' : 'Navigation'}
      </button>}
    </header>
    {sidebar.error && <div className="audit-preference-notice" role="status">
      <span>{sidebar.error}</span><button className="audit-button audit-button-secondary" type="button" onClick={sidebar.dismissError}>Dismiss</button>
    </div>}
    {hasWorkspace && <JobContext preview={jobId === 'preview'} state={jobState} onLayout={() => { void openLayout() }} openingLayout={openingLayout} />}
    {layoutError && <div className="audit-draft-notice" role="alert">
      <span>{layoutError}</span><button type="button" className="audit-button audit-button-secondary" onClick={() => setLayoutError(null)}>Dismiss</button>
    </div>}
    {openingLayout && <div role="status" className="audit-layout-transition">Saving audit changes and opening Layout...</div>}
    {attention && <div className="audit-draft-notice" role="status">
      <span>Audit changes remain unsaved in this tab.</span>
      <a className="audit-button audit-button-secondary" href={workspaceHref(attention.id,
        attention.getSnapshot().dirty.some(id => id.startsWith('/building/')) ? 'building' : 'job')}>Return to unsaved edits</a>
    </div>}
    {atticAttention && <div className="audit-draft-notice" role="status">
      <span>Attic edits remain unsaved in this tab.</span>
      <a className="audit-button audit-button-secondary" href={workspaceHref(atticAttention.id, 'envelope')}>Return to attic edits</a>
    </div>}
    <div className="audit-shell-body">
      {hasWorkspace && <aside id="audit-navigation" className={`audit-sidebar${navigationOpen ? ' audit-sidebar-open' : ''}`}>
        <div className="audit-sidebar-toolbar">
          <span className="audit-nav-label">Navigation</span>
          <button className="audit-sidebar-toggle" type="button" aria-controls="audit-section-links"
            aria-expanded={!sidebar.collapsed} aria-label={sidebar.collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={sidebar.collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={sidebar.toggle}>
            <Icon name={sidebar.collapsed ? 'expand' : 'collapse'} />
          </button>
        </div>
        <nav id="audit-section-links" aria-label="Audit navigation" onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) {
            setNavigationOpen(false)
            heading.current?.focus({ preventScroll: true })
          }
        }}>
          <p className="audit-nav-label">Workspace</p>
          <NavigationLink href="#/" active={false} icon="recent" title="Recent Jobs" />
          <NavigationLink href="#/new" active={false} icon="plus" title="New Job" />
          <div className="audit-nav-divider" />
          <p className="audit-nav-label">Audit sections</p>
          <NavigationLink href={workspaceHref(jobId)} active={route.page === 'dashboard'} icon="dashboard" title="Job Dashboard" />
          {auditSections.map(({ id, title: sectionTitle }) =>
            <NavigationLink key={id} href={workspaceHref(jobId, id)}
              active={route.page === 'section' && route.section === id} icon={id} title={sectionTitle} />)}
        </nav>
      </aside>}
      <main className="audit-main" id="audit-content">
        {!hasWorkspace && <div className="audit-context"><span>Your local workspace</span><span className="audit-context-detail">No cloud sync</span></div>}
        <div className="audit-page-heading">
          <div><p className="audit-eyebrow">{hasWorkspace ? 'Audit workspace' : 'Your workspace'}</p>
            <h1 ref={heading} tabIndex={-1}>{title}</h1>
            <p className="audit-page-description">{route.page === 'recent'
              ? 'An organized start to every home assessment.'
              : route.page === 'dashboard'
                ? 'A clear path through the home, one section at a time.'
                : 'A dedicated space for the next part of your audit.'}</p>
          </div>
          {route.page === 'recent' && <a className="audit-button" href="#/new"><Icon name="plus" />New Job</a>}
          {route.page === 'new' && <a className="audit-button audit-button-secondary" href="#/">Recent Jobs</a>}
          {route.page === 'section' && <a className="audit-button audit-button-secondary" href={workspaceHref(jobId)}>
            <Icon name="dashboard" />Dashboard</a>}
        </div>
        <div ref={workspace} className={`audit-workspace ${route.page === 'new' || route.page === 'recent' || editingForm ? 'audit-workspace-panel' : 'audit-scroll-region'}`}
          role="region" aria-label={`${title} content`} tabIndex={0}>
          <NewJob repository={repository} hidden={route.page !== 'new'} onCreated={() => setCreatedVersion((value) => value + 1)}
            onSaveState={setCreationState} />
          {editingJob && session ? <JobInformation key={session.id} session={session} snapshot={snapshot} /> :
            editingBuilding && session ? <BuildingInformation key={session.id} session={session} snapshot={snapshot} repository={repository} /> :
            editingEnvelope && attic.session && attic.snapshot ? <EnvelopeInformation session={attic.session} snapshot={attic.snapshot} /> :
            editingMechanical && attic.session && attic.snapshot ? <MechanicalInformation session={attic.session} snapshot={attic.snapshot} /> :
            (editingEnvelope || editingMechanical) ? <section role="alert">Editing requires an audit repository with measurement support. No changes were saved.</section> :
            <RouteContent recordsVersion={createdVersion} route={route} repository={repository} jobState={jobState} onRetry={refreshJob} />}
        </div>
        <footer className="audit-footer" data-save-state={creationState}><span>HOME AUDIT</span><span role="status">{creationState === 'saving'
          ? 'Saving new job locally...' : creationState === 'error' ? 'New Job was not saved. Return to New Job to retry.'
            : creationState === 'saved' ? 'New job saved locally. No map data was changed.' : 'Local jobs and layouts. No cloud synchronization.'}</span></footer>
      </main>
    </div>
  </div>
}
