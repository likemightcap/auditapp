import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { evaluateCompletion, resolveCompletionProfile, type CompletionProfile } from '../domain/validation/completion'
import { createDefaultAuditProfile, DEFAULT_PROFILE_ID, DEFAULT_PROFILE_LABEL } from '../domain/validation/defaultProfile'
import { useBuildingLayout } from './building/useBuildingLayout'
import { ReviewContext } from './review/ReviewContext'
import { ReviewWorkspace } from './review/ReviewWorkspace'
import { sectionFor, subsectionFor, type ReviewFinding } from './review/presentation'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { auditSections, parseAuditRoute, routeTitle, workspaceHref } from './routes'
import type { AuditRoute, SectionId } from './routes'
import { useAuditViewport } from './useAuditViewport'
import type { AuditJob } from '../domain/audit/model'
import type { AuditRepository } from '../repositories/AuditRepository'
import type { LayoutRepository } from '../layout/layoutDocument'
import { RecentJobs } from './jobs/RecentJobs'
import { NewJob } from './jobs/NewJob'
import { JobRecord } from './jobs/JobRecord'
import { JobContext } from './jobs/JobContext'
import type { ReadState } from './jobs/useAuditRead'
import { LayoutWorkspace } from './LayoutWorkspace'
import { NotesWorkspace } from './attachments/NotesWorkspace'
import { attachmentSections } from '../domain/audit/model'
import { useSidebarPreference } from './useSidebarPreference'
import { useJobSession } from './job-info/useJobSession'
import { JobInformation } from './job-info/JobInformation'
import { BuildingInformation } from './building/BuildingInformation'
import { EnvelopeInformation } from './envelope/EnvelopeInformation'
import { useAtticSession } from './envelope/useAtticSession'
import { MechanicalInformation } from './mechanical/MechanicalInformation'
import { DiagnosticsInformation } from './diagnostics/DiagnosticsInformation'
import type { FieldOwnershipResolver } from '../domain/audit/fieldOwnership'
import { mapHref, parseLayoutReturn, RETURN_KEY } from '../layout/navigation'
import { PhotoActions } from './DesignSystem'
import type { PhotoAction } from './attachments/PhotoWorkspace'
import type { PropertyPhotoRepository } from '../repositories/AuditPhotos'
import type { AuditPhotoRepository } from '../repositories/AuditPhotos'
import { presentWorkflowProgress } from './progress'
import { WorkflowFooter, WorkflowNavigation } from './WorkflowNavigation'
import { readWorkspacePreference, rememberWorkspace } from './workspacePreference'
import { sections as jobSubsections } from './job-info/fields'
import { buildingSections } from './building/fields'
import './design-system.css'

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
  'hvac-dhw': ['HVAC zones', 'Heating, cooling & distribution', 'Domestic hot water'],
  testing: ['Health & Safety', 'Blower Door', 'Combustion & CAZ', 'Duct Testing', 'Ventilation'],
  layout: ['Saved Home Layout'],
  review: ['Section overview', 'Unresolved observations', 'Review notes'],
}

function SectionPlaceholder({ sectionId }: { sectionId: SectionId }) {
  const index = auditSections.findIndex(({ id }) => id === sectionId)
  const section = auditSections[index]
  return <>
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
  </>
}

type ShellRepository = AuditRepository & Partial<Pick<LayoutRepository, 'getLayout'>>

function RouteContent({ route, repository, jobState, onRetry, recordsVersion, onOpenLayout, openingLayout }: {
  route: AuditRoute; repository: ShellRepository; jobState: ReadState<AuditJob | null>; onRetry: () => void; recordsVersion: number
  onOpenLayout: (view?: '3d') => void; openingLayout: boolean
}) {
  const sectionContent = (jobId: string, section: SectionId) => section === 'layout'
    ? <LayoutWorkspace key={jobId} jobId={jobId} repository={repository}
      onOpen={onOpenLayout} opening={openingLayout} />
    : <SectionPlaceholder sectionId={section} />
  if ((route.page === 'dashboard' || route.page === 'section') && route.jobId !== 'preview') {
    return <JobRecord state={jobState} onRetry={onRetry}>
      {(job) => route.page === 'dashboard'
        ? <p role="status">Restoring your audit workspace...</p>
        : sectionContent(job.id, route.section)}
    </JobRecord>
  }
  switch (route.page) {
    case 'recent': return <RecentJobs key={recordsVersion} repository={repository} />
    case 'dashboard': return <p role="status">Restoring your audit workspace...</p>
    case 'section': return sectionContent(route.jobId, route.section)
    case 'new': return null
    case 'not-found': return <section className="audit-placeholder">
      <h2>This audit page does not exist</h2>
      <p>The address is invalid or refers to a section that is not available.</p>
      <a className="audit-button" href="#/">Back to Recent Jobs <Icon name="arrow" /></a>
    </section>
  }
}

const noProfiles: readonly CompletionProfile[] = []
export function AuditShell({ repository, resolveOwnership, completionProfiles = noProfiles, policyLabel }: {
  repository: ShellRepository; resolveOwnership?: FieldOwnershipResolver
  completionProfiles?: readonly CompletionProfile[]; policyLabel?: string
}) {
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
  const [restoredJob, setRestoredJob] = useState<string | null>(null)
  const navigating = useRef(false)
  const notesFlush = useRef<(() => Promise<void>) | null>(null)
  const notePending = useRef(false)
  const photoLaunch = useRef<((action: PhotoAction) => void) | null>(null)
  const photoRepository = 'listPhotos' in repository && 'importPhotos' in repository && 'unassignPhoto' in repository
    ? repository as AuditPhotoRepository : undefined
  const [notesOwner, setNotesOwner] = useState('')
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
  const editingDiagnostics = route.page === 'section' && route.section === 'testing' && activeJobId !== null
  const editingMeasuredWorkspace = editingEnvelope || editingMechanical || editingDiagnostics
  const attic = useAtticSession(repository, activeJobId, editingMeasuredWorkspace,
    () => { refreshJob(); onJobSaved() })
  const jobState = snapshot.read
  const loadedJobId = snapshot.base?.id
  const currentSection = route.page === 'section' ? route.section : undefined
  const savedJob = jobState.status === 'ready' && jobState.data?.id === activeJobId ? jobState.data : null
  const attachmentJob = savedJob ?? (jobState.status === 'loading' && snapshot.base?.id === activeJobId ? snapshot.base : null)
  const attachmentSection = attachmentSections.find(section => section === currentSection)
  const attachmentKey = attachmentJob && attachmentSection ? `${attachmentJob.id}:${attachmentSection}` : ''
  const layout = useBuildingLayout(repository, activeJobId ?? 'preview')
  const layoutMap = activeJobId && layout.state.status === 'ready' ? layout.state.map : null
  const defaultProfile = useMemo(() => createDefaultAuditProfile(layoutMap), [layoutMap])
  const profile = savedJob ? resolveCompletionProfile(savedJob, [...completionProfiles, defaultProfile]) ??
    (savedJob.review.profileId === null ? defaultProfile : null) : null
  const evaluatedJob = useMemo(() => {
    if (!savedJob || !profile) return savedJob
    if (editingMeasuredWorkspace && attic.snapshot?.draft?.id === savedJob.id) return attic.snapshot.draft
    if (session && snapshot.base?.id === savedJob.id && snapshot.dirty.length) return session.preview().job
    return savedJob
  }, [savedJob, profile, editingMeasuredWorkspace, attic.snapshot?.draft, session, snapshot])
  const result = useMemo(() => evaluatedJob && profile ? evaluateCompletion(evaluatedJob, profile) : null, [evaluatedJob, profile])
  const progress = presentWorkflowProgress(result)
  const [resolution, setResolution] = useState<{ jobId: string; section: SectionId; path: string; subsection?: string } | null>(null)
  const resolveFinding = (finding: ReviewFinding) => workspaceHref(activeJobId ?? 'preview', sectionFor(finding.module))
  useEffect(() => {
    if (!resolution || resolution.jobId !== activeJobId || resolution.section !== currentSection) return
    const { path, subsection } = resolution
    let openedRecord = false
    let attempts = 0
    const timer = window.setInterval(() => {
      const panel = workspace.current
      if (!panel || ++attempts > 40) { window.clearInterval(timer); return }
      const tab = subsection ? panel.querySelector<HTMLButtonElement>(`[data-subsection="${subsection}"]`) : null
      if (tab && tab.getAttribute('aria-selected') !== 'true') { tab.click(); return }
      if (!openedRecord) {
        const record = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-review-record]')).find(button =>
          path === button.dataset.reviewRecord || path.startsWith(`${button.dataset.reviewRecord}/`))
        if (record) { openedRecord = true; record.click(); return }
      }
      const field = panel.querySelector<HTMLElement>(`[data-field-id="${CSS.escape(path)}"]`)
      if (!field && attempts < 6) return
      const focus = field?.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])') ??
        (openedRecord ? null : tab)
      field?.scrollIntoView({ block: 'nearest' })
      focus?.focus({ preventScroll: true })
      window.clearInterval(timer)
      setResolution(null)
    }, 75)
    return () => window.clearInterval(timer)
  }, [activeJobId, currentSection, resolution])
  const editingJob = route.page === 'section' && route.section === 'job' && session !== null && snapshot.base !== null &&
    !(jobState.status === 'ready' && jobState.data === null && snapshot.dirty.length === 0)
  const editingBuilding = route.page === 'section' && route.section === 'building' && session !== null && snapshot.base !== null &&
    !(jobState.status === 'ready' && jobState.data === null && snapshot.dirty.length === 0)
  const editingForm = editingJob || editingBuilding || editingMeasuredWorkspace && attic.session !== null
  const attention = unsaved.find((value) => value !== session || !editingForm)
  const atticAttention = attic.unsaved.find(value => value !== attic.session || !editingMeasuredWorkspace)
  const saveFeedback = snapshot.saving || attic.snapshot?.saving
    ? { state: 'saving', label: 'Saving locally...' } as const
    : snapshot.error || Object.keys(snapshot.errors).length || attic.snapshot?.error
      ? { state: 'error', label: 'Not saved - review edits' } as const
      : snapshot.dirty.length || attic.snapshot?.dirty
        ? { state: 'dirty', label: 'Unsaved changes' } as const : { state: 'saved', label: 'Saved locally' } as const

  useEffect(() => {
    if (route.page !== 'dashboard') return
    let section: SectionId = 'job'
    try { section = readWorkspacePreference(localStorage, jobId)?.section ?? 'job' }
    catch (error) {
      console.warn('Unable to restore audit location.', error)
      setLayoutError('The saved location could not be restored. Job information was opened; audit data is unchanged.')
    }
    window.location.replace(workspaceHref(jobId, section))
  }, [route.page, jobId])

  useEffect(() => {
    if (!session || loadedJobId !== activeJobId || restoredJob === activeJobId) return
    try {
      const saved = readWorkspacePreference(localStorage, session.id)
      const jobSection = jobSubsections.find(item => item.id === saved?.subsections.job)
      const buildingSection = buildingSections.find(item => item.id === saved?.subsections.building)
      if (jobSection) session.selectSection(jobSection.id)
      if (buildingSection) session.selectBuildingSection(buildingSection.id)
    } catch (error) {
      console.warn('Unable to restore audit subsections.', error)
      setLayoutError('Saved subsections could not be restored. Your audit data is unchanged.')
    }
    setRestoredJob(session.id)
  }, [session, loadedJobId, activeJobId, restoredJob])

  useEffect(() => {
    if (!activeJobId || restoredJob !== activeJobId || !currentSection) return
    try {
      rememberWorkspace(localStorage, activeJobId, currentSection,
        { job: snapshot.section, building: snapshot.buildingSection })
    } catch (error) {
      console.warn('Unable to remember audit location.', error)
      setLayoutError('Audit location could not be remembered. Navigation still works in this tab.')
    }
  }, [activeJobId, restoredJob, currentSection, snapshot.section, snapshot.buildingSection])
  const showStorage = () => setLayoutError('Jobs and layouts are stored in this browser. Cloud synchronization is not available. Do not clear browser storage.')
  const openLayout = async (view?: '3d') => {
    if (openingLayout) return
    if (document.querySelector('dialog[open]')) return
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
      await notesFlush.current?.()
      const current = await repository.get(activeJobId)
      if (!current) throw new Error('This job was deleted. No map was opened.')
      if (window.location.hash !== hash) throw new Error('The audit location changed. Open Layout again from the current job.')
      const context = parseLayoutReturn({
        jobId: activeJobId, section: route.page === 'section' ? route.section : undefined,
        subsection: session?.getSnapshot().section,
        buildingSubsection: editingBuilding ? session?.getSnapshot().buildingSection : undefined,
        scrollTop: (document.querySelector('.audit-info-body') ?? workspace.current)?.scrollTop ?? 0,
      })
      sessionStorage.setItem(RETURN_KEY, JSON.stringify(context))
      const target = new URL(mapHref(activeJobId), window.location.href)
      if (view) target.searchParams.set('view', view)
      window.location.assign(target.href)
    } catch (error) {
      setLayoutError(error instanceof Error ? error.message : 'Unable to save and open Layout. Your audit remains open.')
      setOpeningLayout(false)
    }
  }

  useEffect(() => {
    if (openingLayout || !session || !loadedJobId || loadedJobId !== activeJobId || restoredJob !== activeJobId) return
    if ((currentSection === 'envelope' || currentSection === 'hvac-dhw') && attic.snapshot?.status !== 'ready') return
    try {
      const raw = sessionStorage.getItem(RETURN_KEY)
      if (!raw) return
      const context = parseLayoutReturn(JSON.parse(raw))
      const section = currentSection
      if (context.jobId !== activeJobId || context.section !== section) return
      // The Program subsection was removed; an older return location simply opens the default Job subsection.
      if (context.subsection && context.subsection !== 'program') session.selectSection(context.subsection)
      if (context.buildingSubsection) session.selectBuildingSection(context.buildingSubsection)
      if (context.envelope) setResolution({ jobId: activeJobId, section: 'envelope', ...context.envelope })
      sessionStorage.removeItem(RETURN_KEY)
      requestAnimationFrame(() => {
        const panel = document.querySelector('.audit-info-body') ?? workspace.current
        if (panel) panel.scrollTop = context.scrollTop
      })
    } catch (error) {
      setLayoutError(error instanceof Error ? error.message : 'Unable to restore the prior audit position.')
    }
  }, [session, loadedJobId, activeJobId, currentSection, hash, openingLayout, restoredJob, attic.snapshot?.status])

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

  const workspaceContent = <ReviewContext.Provider value={{ result, section: currentSection }}>
    {currentSection === 'review' && attachmentJob ? <ReviewWorkspace key={attachmentJob.id} job={attachmentJob} repository={repository}
      result={result} progress={progress} profile={profile} policyLabel={profile ? profile.id === DEFAULT_PROFILE_ID ? `${DEFAULT_PROFILE_LABEL} - no audit template assigned` : policyLabel : undefined}
      prepare={async () => {
        await flushAll()
        await attic.flushAll()
        await notesFlush.current?.()
        for (const section of attachmentSections) {
          const draft = localStorage.getItem(`audit-app.note-draft.v1.${encodeURIComponent(attachmentJob.id)}.${section}`)
          if (draft) throw new Error(`Recover the unsaved Notes in ${auditSections.find(item => item.id === section)?.title ?? section} before continuing.`)
        }
      }}
      pending={Boolean(unsaved.length || attic.unsaved.length || snapshot.saving)}
      onSaved={() => { refreshJob(); onJobSaved() }} resolve={resolveFinding} onResolve={finding => {
        setResolution({ jobId: attachmentJob.id, section: sectionFor(finding.module),
          path: finding.path, subsection: subsectionFor(finding.module, finding.path) })
      }} /> :
      editingJob && session ? <JobInformation key={session.id} session={session} snapshot={snapshot}
        photos={'getPropertyPhotos' in repository && 'setPropertyPhoto' in repository ? repository as PropertyPhotoRepository : undefined} /> :
      editingBuilding && session ? <BuildingInformation key={session.id} session={session} snapshot={snapshot} repository={repository} /> :
      editingEnvelope && attic.session && attic.snapshot ? <EnvelopeInformation key={jobId} session={attic.session} snapshot={attic.snapshot} /> :
      editingMechanical && attic.session && attic.snapshot ? <MechanicalInformation key={jobId} session={attic.session} snapshot={attic.snapshot}
        onOpenLayout={() => { void openLayout() }} /> :
      editingDiagnostics && attic.session && attic.snapshot ? <DiagnosticsInformation key={jobId} session={attic.session} snapshot={attic.snapshot} /> :
      editingMeasuredWorkspace ? <section role="alert">Editing requires an audit repository with measurement support. No changes were saved.</section> :
      <RouteContent recordsVersion={createdVersion} route={route} repository={repository} jobState={jobState} onRetry={refreshJob}
        onOpenLayout={view => { void openLayout(view) }} openingLayout={openingLayout} />}
  </ReviewContext.Provider>
  return <div className="audit-shell" ref={shell} data-job-workspace={hasWorkspace} data-sidebar-collapsed={sidebar.collapsed}
    onClickCapture={(event) => {
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      const href = anchor?.getAttribute('href')
      if (href?.startsWith('#/') && !anchor?.closest('.audit-review-findings')) setResolution(null)
      if (href?.startsWith('#/') && href !== hash && (unsaved.length || attic.unsaved.length || snapshot.saving || notePending.current)) {
        event.preventDefault()
        if (navigating.current) return
        navigating.current = true
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        void (async () => {
          try {
            await flushAll()
            await attic.flushAll()
            await notesFlush.current?.()
            if (window.location.hash === hash) window.location.hash = href
          } catch (error) {
            setLayoutError(error instanceof Error ? error.message : 'Changes are not saved. Correct the entry or retry before leaving.')
          } finally { navigating.current = false }
        })()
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
    {!hasWorkspace && <header className="audit-header">
      <a className="audit-brand" href="#/" aria-label="Home Audit, Recent Jobs">
        <span className="audit-brand-mark"><Icon name="envelope" /></span>
        <span><strong>Home Audit</strong><span className="audit-brand-subtitle">Field workspace</span></span>
      </a>
      <span className="audit-shell-badge">Local audit workspace</span>
    </header>}
    {sidebar.error && <div className="audit-preference-notice" role="status">
      <span>{sidebar.error}</span><button className="audit-button audit-button-secondary" type="button" onClick={sidebar.dismissError}>Dismiss</button>
    </div>}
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
        <a className="audit-rail-brand" href="#/" aria-label="Home Audit, My Jobs" title="My Jobs"><Icon name="envelope" /><span>HOME AUDIT</span></a>
        <nav id="audit-section-links" aria-label="Application navigation" onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) {
            setNavigationOpen(false)
            heading.current?.focus({ preventScroll: true })
          }
        }}>
          <NavigationLink href="#/" active={false} icon="home" title="My Jobs" />
          <NavigationLink href={workspaceHref(jobId, currentSection ?? 'job')} active icon="job" title="Active Job" />
          <div className="audit-nav-divider" />
          <button type="button" className="audit-nav-link" title="Local storage only. Cloud sync is not available."
            aria-label="Storage status: local only, no cloud sync" onClick={showStorage}>
            <Icon name="storage" /><span>Local storage</span></button>
          <button type="button" className="audit-nav-link" disabled title="Settings is not available yet"
            aria-label="Settings: not available yet"><Icon name="settings" /><span>Settings · Later</span></button>
        </nav>
        <div className="audit-sidebar-toolbar">
          <button className="audit-sidebar-toggle" type="button" aria-controls="audit-section-links"
            aria-expanded={!sidebar.collapsed} aria-label={sidebar.collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={sidebar.collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={sidebar.toggle}>
            <Icon name={sidebar.collapsed ? 'expand' : 'collapse'} />
          </button>
        </div>
      </aside>}
      <main className="audit-main" id="audit-content">
        {hasWorkspace && <>
          <button ref={menuButton} className="audit-menu-button" type="button" aria-controls="audit-navigation"
            aria-label={navigationOpen ? 'Close navigation' : 'Navigation'} aria-expanded={navigationOpen}
            onClick={() => setNavigationOpen(!navigationOpen)}><Icon name="menu" /></button>
          <JobContext preview={jobId === 'preview'} state={jobState} saveFeedback={saveFeedback} progress={progress.overall}
            onStorage={showStorage} photos={'getPropertyPhotos' in repository && 'setPropertyPhoto' in repository ? repository as PropertyPhotoRepository : undefined} />
          <WorkflowNavigation jobId={jobId} section={currentSection ?? 'job'} progress={progress} />
        </>}
        {!hasWorkspace && <div className="audit-context"><span>Your local workspace</span><span className="audit-context-detail">No cloud sync</span></div>}
        <div className="audit-page-heading">
          {hasWorkspace && <span className="audit-section-emblem"><Icon name={currentSection ?? 'job'} /></span>}
          <div><p className="audit-eyebrow">{hasWorkspace ? 'Audit workspace' : 'Your workspace'}</p>
            <h1 ref={heading} tabIndex={-1}>{title}</h1>
            <p className="audit-page-description">{route.page === 'recent'
              ? 'An organized start to every home assessment.'
              : route.page === 'dashboard'
                ? 'A clear path through the home, one section at a time.'
                : auditSections.find(item => item.id === currentSection)?.description ?? 'A dedicated space for your audit.'}</p>
          </div>
          {route.page === 'recent' && <a className="audit-button" href="#/new"><Icon name="plus" />New Job</a>}
          {route.page === 'new' && <a className="audit-button audit-button-secondary" href="#/">Recent Jobs</a>}
          {route.page === 'section' && <div className="audit-section-actions">
            <PhotoActions scope={title}
              onTake={attachmentKey && photoRepository ? () => photoLaunch.current?.('camera-picker') : undefined}
              onAdd={attachmentKey && photoRepository ? () => photoLaunch.current?.('file-picker') : undefined} />
            <button type="button" className="audit-button audit-button-secondary" disabled={!attachmentKey}
              onClick={() => setNotesOwner(attachmentKey)}>
              <Icon name="notebook" /><span>Add note</span></button>
          </div>}
        </div>
        <div ref={workspace} className={`audit-workspace ${route.page === 'new' || route.page === 'recent' || editingForm || currentSection === 'layout' ? 'audit-workspace-panel' : 'audit-scroll-region'}`}
          role="region" aria-label={`${title} content`} tabIndex={0}>
          <NewJob repository={repository} hidden={route.page !== 'new'} onCreated={() => setCreatedVersion((value) => value + 1)}
            onSaveState={setCreationState} />
          {attachmentJob && attachmentSection ? <NotesWorkspace key={attachmentKey} job={attachmentJob} section={attachmentSection}
            title={title} repository={repository} resolveOwnership={resolveOwnership} flushRef={notesFlush}
            photoRepository={photoRepository} photoLaunch={photoLaunch} notePending={notePending}
            prepare={async () => { await flushAll(); await attic.flushAll() }}
            onSaved={() => { refreshJob(); attic.refresh(); onJobSaved() }}
            open={notesOwner === attachmentKey} setOpen={open => setNotesOwner(open ? attachmentKey : '')}>
            {workspaceContent}
          </NotesWorkspace> : workspaceContent}
        </div>
        {hasWorkspace ? <WorkflowFooter jobId={jobId} section={currentSection ?? 'job'}
          layoutDisabled={!activeJobId || jobState.status !== 'ready' || !jobState.data || openingLayout}
          onOpenLayout={() => { void openLayout() }} /> :
        <footer className="audit-footer" data-save-state={creationState}><span>HOME AUDIT</span><span role="status">{creationState === 'saving'
          ? 'Saving new job locally...' : creationState === 'error' ? 'New Job was not saved. Return to New Job to retry.'
            : creationState === 'saved' ? 'New job saved locally. No map data was changed.' : 'Local jobs and layouts. No cloud synchronization.'}</span></footer>}
      </main>
    </div>
  </div>
}
