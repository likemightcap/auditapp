import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { auditSections, parseAuditRoute, routeTitle, workspaceHref } from './routes'
import type { AuditRoute, SectionId } from './routes'
import { useAuditViewport } from './useAuditViewport'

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

function RecentJobs() {
  return <>
    <div className="audit-empty-state">
      <div className="audit-empty-art"><Icon name="recent" /></div>
      <span className="audit-eyebrow">A home for your fieldwork</span>
      <h2>Your jobs will appear here</h2>
      <p>This space is reserved for recent audits. Saved records are not connected in this shell preview.</p>
      <a className="audit-button" href={workspaceHref('preview')}>Explore workspace <Icon name="arrow" /></a>
    </div>
    <div className="audit-info-grid">
      <article className="audit-info-card"><Icon name="dashboard" /><div>
        <h2>One organized workspace</h2>
        <p>Explore the planned sections, from job details through audit review.</p>
      </div></article>
      <article className="audit-info-card"><Icon name="layout" /><div>
        <h2>A familiar foundation</h2>
        <p>The existing home layout map remains a separate, unchanged application.</p>
      </div></article>
    </div>
  </>
}

function Dashboard({ jobId }: { jobId: string }) {
  return <>
    <PreviewNote>Navigation only. No job records, completion scores, or save states are loaded.</PreviewNote>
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

function RouteContent({ route }: { route: AuditRoute }) {
  switch (route.page) {
    case 'recent': return <RecentJobs />
    case 'dashboard': return <Dashboard jobId={route.jobId} />
    case 'section': return <SectionPlaceholder jobId={route.jobId} sectionId={route.section} />
    case 'new': return <>
      <PreviewNote>Job creation is not available in this phase. No data will be collected or saved.</PreviewNote>
      <section className="audit-placeholder">
        <span className="audit-icon-tile audit-icon-tile-large"><Icon name="plus" /></span>
        <span className="audit-eyebrow">A future starting point</span>
        <h2>A new audit starts here</h2>
        <p>The new-job workflow will be added in a later approved phase. For now, explore the workspace without creating a record.</p>
        <a className="audit-button" href={workspaceHref('preview')}>Explore workspace <Icon name="arrow" /></a>
      </section>
    </>
    case 'not-found': return <section className="audit-placeholder">
      <h2>This audit page does not exist</h2>
      <p>The address is invalid or refers to a section that is not available.</p>
      <a className="audit-button" href="#/">Back to Recent Jobs <Icon name="arrow" /></a>
    </section>
  }
}

export function AuditShell() {
  const hash = useSyncExternalStore(subscribeToHash, getHash)
  const route = parseAuditRoute(hash)
  const title = routeTitle(route)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  useAuditViewport(shell)
  const hasWorkspace = route.page === 'dashboard' || route.page === 'section'
  const jobId = hasWorkspace ? route.jobId : 'preview'
  const context = hasWorkspace ? (jobId === 'preview' ? 'Workspace preview' : 'Unloaded job workspace') : 'No job selected'

  useEffect(() => {
    document.title = `${title} | Home Audit`
    setNavigationOpen(false)
    heading.current?.focus({ preventScroll: true })
    workspace.current?.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [hash, title])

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
      <span className="audit-shell-badge">Phase 1B <span aria-hidden="true">/</span> Interface preview</span>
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
        <div className="audit-sidebar-note"><span className="audit-eyebrow">Shell preview</span>
          <p>Explore the structure.<br />No job data is loaded or saved.</p></div>
      </aside>
      <main className="audit-main" id="audit-content">
        <div className="audit-context"><span>{context}</span><span className="audit-context-detail">Navigation only</span></div>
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
        <div ref={workspace} className="audit-workspace audit-scroll-region" role="region" aria-label={`${title} content`} tabIndex={0}>
          <RouteContent route={route} />
        </div>
        <footer className="audit-footer"><span>HOME AUDIT</span><span>Interface preview. No audit data is saved.</span></footer>
      </main>
    </div>
  </div>
}
