import { Icon } from './Icon'

export function LayoutWorkspace() {
  return <section className="audit-layout-access" aria-label="Protected map access">
    <div className="audit-map-note">
      <div>
        <span className="audit-icon-tile"><Icon name="layout" /></span>
        <h2>Home Layout</h2>
        <p>Open the existing mapping application in a separate tab. Your audit workspace stays open here.</p>
      </div>
      <a className="audit-button" href="./index.html" target="_blank" rel="noopener noreferrer">
        Open Home Layout <Icon name="external" /><span className="audit-sr-only"> (new tab)</span>
      </a>
    </div>
    <div className="audit-layout-limits">
      <h2>Map data is not linked to this job</h2>
      <p>The map uses manual JSON Save/Load. Opening it does not load this job's layout,
        associate a drawing with this job, or save anything to the audit record. Nothing transfers automatically.</p>
    </div>
    <ol className="audit-layout-steps">
      <li><strong>Open a separate map</strong><span>A new tab is opened, not an existing drawing tab.</span></li>
      <li><strong>Save your drawing manually</strong><span>Use the map's JSON Save/Load controls. Save before closing the map tab.</span></li>
      <li><strong>Return to this audit tab</strong><span>Switch back here to continue or use Dashboard above.
        The map's own return control is unchanged and is not job-aware.</span></li>
    </ol>
  </section>
}
