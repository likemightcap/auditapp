import { Icon } from './Icon'
import { workspaceHref } from './routes'

export function LayoutWorkspace({ jobId }: { jobId: string }) {
  return <section className="audit-layout-access" aria-label="Protected map access">
    <div className="audit-map-note">
      <div>
        <span className="audit-icon-tile"><Icon name="layout" /></span>
        <h2>Home Layout</h2>
        <p>Open this job's layout in the dedicated map document. Return To Job brings you back to your audit workspace.</p>
      </div>
      {jobId !== 'preview' && <a className="audit-button" href={workspaceHref(jobId, 'layout')}>
        Open Home Layout <Icon name="layout" />
      </a>}
    </div>
    <div className="audit-layout-limits">
      <h2>{jobId === 'preview' ? 'Choose a saved job first' : 'A separate layout for this job'}</h2>
      <p>Completed map edits save locally in this browser. JSON Save/Load remains available for portable backups.
        Supported map measurements appear as source-aware references in Building and Envelope.
        Manual overrides and assessment observations remain under your control.</p>
    </div>
    <ol className="audit-layout-steps">
      <li><strong>Open this job's layout</strong><span>Your audit edits must save successfully before leaving.</span></li>
      <li><strong>Finish each edit</strong><span>Autosave excludes temporary previews and cancelable edits.</span></li>
      <li><strong>Return To Job</strong><span>The map saves before returning to your previous audit section.</span></li>
    </ol>
  </section>
}
