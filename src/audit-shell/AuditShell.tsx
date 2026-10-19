import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
import { fieldText, jobAddress, jobCustomer, jobStatus } from './jobs/jobDetails'

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

const getHash = () => window.location.hash

function NavigationLink({ href, active, icon, title }: {
  href: string; active: boolean; icon: IconName; title: string
}) {
  return <a className="audit-nav-link" href={href} aria-current={active ? 'page' : undefined}>
    <Icon name={icon} /><span>{title}</span>
  </a>
}

function PreviewNote({ children }: { children: React.ReactNode }) {
  return <div className="audit-preview-note"><span className="audit-preview-label">Preview</span><p>{children}</p></div>
}

function Dashboard({ jobId, job }: { jobId: string; job?: AuditJob }) {
  return <>
    {job ? <div className="audit-record-summary" data-job-id={job.id}>
      <strong>{jobAddress(job)}</strong>
      <p>{jobCustomer(job)} <span className="audit-job-status">{jobStatus(job)}</span></p>
      <p>Audit date: {fieldText(job.auditMetadata.auditDate)} · Loaded from this browser. Sections remain previews.</p>
    </div> : <PreviewNote>Navigation preview only. No job record is selected.</PreviewNote>}
    <div className="audit-section-heading"><h2>Audit workspace</h2><span>Explore each section</span></div>
    <div className="audit-section-grid">
      {auditSections.map((section) => <a key={section.id} className="audit-section-card"
        href={workspaceHref(jobId, section.id)}>
        <div className="audit-card-top"><span className="audit-icon-tile"><Icon name={section.id} /></span>
          <h3>{section.title}</h3></div>
        <p>{section.description}</p>
        <span className="audit-card-action">Open section <Icon name="arrow" /></span>
      </a>)}
    </div>
  </>
}

const sectionTopics: Record<SectionId, readonly string[]> = {
  job: ['Customer & property', 'Visit details', 'Job notes'],
  building: ['Home characteristics', 'Occupancy', 'Utility context'],
  envelope: ['Foundation & walls', 'Attic & roof', 'Windows & doors'],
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
    {sectionId === 'layout' && <section className="audit-map-note">
      <div><h2>The original map is still available</h2>
        <p>Open it as a separate document in a new tab. It is not linked to this job.
          Map saving and loading remain manual JSON download/import; nothing transfers automatically.</p></div>
      <a className="audit-button audit-button-secondary" href="./index.html" target="_blank" rel="noopener noreferrer">
        Open standalone map <Icon name="external" /><span className="audit-sr-only"> (new tab)</span>
      </a>
    </section>}
    <nav className="audit-section-pager" aria-label="Section navigation">
      <a className="audit-button audit-button-secondary"
        href={workspaceHref(jobId, previous?.id)}>{previous ? previous.title : 'Job Dashboard'}</a>
      {next && <a className="audit-button audit-button-secondary" href={workspaceHref(jobId, next.id)}>
        {next.title}<Icon name="arrow" /></a>}
    </nav>
  </>
}

function RouteContent({ route, repository }: { route: AuditRoute; repository: AuditRepository }) {
  if ((route.page === 'dashboard' || route.page === 'section') && route.jobId !== 'preview') {
    return <JobRecord key={route.jobId} id={route.jobId} repository={repository}>
      {(job) => route.page === 'dashboard'
        ? <Dashboard jobId={job.id} job={job} />
        : <SectionPlaceholder jobId={job.id} sectionId={route.section} />}
    </JobRecord>
  }
  switch (route.page) {
    case 'recent': return <RecentJobs repository={repository} />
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

export function AuditShell({ repository }: { repository: AuditRepository }) {
  const hash = useSyncExternalStore(subscribeToHash, getHash)
  const route = parseAuditRoute(hash)
  const title = routeTitle(route)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [createdVersion, setCreatedVersion] = useState(0)
  const [creationState, setCreationState] = useState<'idle' | 'saving' | 'error' | 'saved'>('idle')
  const heading = useRef<HTMLHeadingElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  useAuditViewport(shell)
  const hasWorkspace = route.page === 'dashboard' || route.page === 'section'
  const jobId = hasWorkspace ? route.jobId : 'preview'
  const context = hasWorkspace ? (jobId === 'preview' ? 'Workspace preview' : 'Local job workspace') : 'Your local workspace'

  useEffect(() => {
    document.title = `${title} | Home Audit`
    setNavigationOpen(false)
    if (route.page === 'new') setCreationState((state) => state === 'saved' ? 'idle' : state)
    heading.current?.focus({ preventScroll: true })
    workspace.current?.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [hash, title, route.page])

  return <div className="audit-shell" ref={shell}>
    <a className="audit-skip-link" href="#audit-content" onClick={(event) => {
      event.preventDefault()
      heading.current?.focus()
    }}>Skip to content</a>
    <header className="audit-header">
      <a className="audit-brand" href="#/" aria-label="Home Audit, Recent Jobs">
        <span className="audit-brand-mark"><Icon name="home" /></span>
        <span><strong>HOME AUDIT</strong><span className="audit-brand-subtitle">Field workspace</span></span>
      </a>
      <span className="audit-shell-badge">Local audit workspace</span>
      <button className="audit-menu-button" type="button" aria-controls="audit-navigation"
        aria-label={navigationOpen ? 'Close navigation' : 'Navigation'}
        aria-expanded={navigationOpen} onClick={() => setNavigationOpen(!navigationOpen)}>
        <Icon name="menu" />{navigationOpen ? 'Close' : 'Navigation'}
      </button>
    </header>
    <div className="audit-shell-body">
      <aside id="audit-navigation" className={`audit-sidebar${navigationOpen ? ' audit-sidebar-open' : ''}`}>
        <nav aria-label="Audit navigation" onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) {
            setNavigationOpen(false)
            heading.current?.focus({ preventScroll: true })
          }
        }}>
          <p className="audit-nav-label">Workspace</p>
          <NavigationLink href="#/" active={route.page === 'recent'} icon="recent" title="Recent Jobs" />
          <NavigationLink href="#/new" active={route.page === 'new'} icon="plus" title="New Job" />
          <div className="audit-nav-divider" />
          <p className="audit-nav-label">Audit sections</p>
          <NavigationLink href={workspaceHref(jobId)} active={route.page === 'dashboard'} icon="dashboard" title="Job Dashboard" />
          {auditSections.map(({ id, title: sectionTitle }) =>
            <NavigationLink key={id} href={workspaceHref(jobId, id)}
              active={route.page === 'section' && route.section === id} icon={id} title={sectionTitle} />)}
        </nav>
        <div className="audit-sidebar-note"><span className="audit-eyebrow">Local workspace</span>
          <p>Jobs stay in this browser.<br />Audit sections are previews.</p></div>
      </aside>
      <main className="audit-main" id="audit-content">
        <div className="audit-context"><span>{context}</span><span className="audit-context-detail">No cloud sync</span></div>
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
          {route.page === 'section' && <a className="audit-button audit-button-secondary" href={workspaceHref(jobId)}>
            <Icon name="dashboard" />Dashboard</a>}
        </div>
        <div ref={workspace} className={`audit-workspace ${route.page === 'new' || route.page === 'recent' ? 'audit-workspace-panel' : 'audit-scroll-region'}`}
          role="region" aria-label={`${title} content`} tabIndex={0}>
          <NewJob repository={repository} hidden={route.page !== 'new'} onCreated={() => setCreatedVersion((value) => value + 1)}
            onSaveState={setCreationState} />
          <RouteContent key={createdVersion} route={route} repository={repository} />
        </div>
        <footer className="audit-footer" data-save-state={creationState}><span>HOME AUDIT</span><span role="status">{creationState === 'saving'
          ? 'Saving new job locally...' : creationState === 'error' ? 'New Job was not saved. Return to New Job to retry.'
            : creationState === 'saved' ? 'New job saved locally. No map data was changed.' : 'Local jobs only. The map remains separate.'}</span></footer>
      </main>
    </div>
  </div>
}
