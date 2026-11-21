import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { workspaceHref } from '../src/audit-shell/routes.ts'

let server, Dashboard, JobContext, LayoutWorkspace
test.before(async () => {
  server = await createServer({
    configFile: false, plugins: [react()], cacheDir: 'node_modules/.cache/audit-dashboard-tests',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  ;({ Dashboard } = await server.ssrLoadModule('/src/audit-shell/Dashboard.tsx'))
  ;({ JobContext } = await server.ssrLoadModule('/src/audit-shell/jobs/JobContext.tsx'))
  ;({ LayoutWorkspace } = await server.ssrLoadModule('/src/audit-shell/LayoutWorkspace.tsx'))
})
test.after(async () => { await server?.close() })
const render = (component, props) => renderToStaticMarkup(createElement(component, props))

test('dashboard has exactly six icon cards with opaque-ID destinations and a separate review action', () => {
  const jobId = 'opaque/job ?#'
  const html = render(Dashboard, { jobId })
  const links = [...html.matchAll(/class="audit-section-card" href="([^"]+)"/g)].map((match) => match[1])
  assert.deepEqual(links, ['job', 'building', 'envelope', 'hvac-dhw', 'testing', 'layout'].map((id) => workspaceHref(jobId, id)))
  assert.equal((html.match(/class="audit-icon-tile"/g) ?? []).length, 6)
  assert.ok(html.includes(`class="audit-review-action" href="${workspaceHref(jobId, 'review')}"`))
  assert.ok(!html.includes('index.html'), 'Layout integration belongs only in the accurate standalone-map placeholder')
})

test('all six completion states are neutral without numerical progress or an executable profile', () => {
  const html = render(Dashboard, { jobId: createAuditJob().id })
  assert.equal((html.match(/>Not configured</g) ?? []).length, 6)
  assert.doesNotMatch(html, /<progress|\d+(?:\.\d+)?%|aria-valuenow/)
})

test('job context uses the canonical identity and escapes customer-supplied markup', () => {
  const job = createAuditJob()
  job.property.addressLine1 = { state: 'answered', value: '<Example> & Road', provenance: null }
  job.customer.owners.push({ id: 'owner-fixture', name: { state: 'answered', value: 'Sample Customer', provenance: null } })
  const html = render(JobContext, { preview: false, state: { status: 'ready', data: job } })
  assert.ok(html.includes(`data-job-id="${job.id}"`))
  assert.ok(html.includes('&lt;Example&gt; &amp; Road'))
  assert.ok(html.includes('Sample Customer'))
  assert.ok(html.includes('aria-label="Change job"'))
})

test('loading, error, missing, and preview contexts never present a loaded job', () => {
  for (const state of [{ status: 'loading' }, { status: 'error', error: new Error('Failure') }, { status: 'ready', data: null }]) {
    const html = render(JobContext, { preview: false, state })
    assert.doesNotMatch(html, /data-job-id|audit-record-summary/)
    assert.ok(html.includes('No job record is currently loaded.'))
  }
  const html = render(JobContext, { preview: true, state: { status: 'ready', data: createAuditJob() } })
  assert.doesNotMatch(html, /data-job-id|audit-record-summary/)
  assert.ok(html.includes('No job record is selected.'))
})

test('Layout uses the guarded job route and explains source-aware measurements without replacing overrides', () => {
  const html = render(LayoutWorkspace, { jobId: 'example-job' })
  assert.match(html, /href="#\/jobs\/example-job\/layout"/)
  assert.match(html, /Completed map edits save locally/)
  assert.match(html, /source-aware references in Building and Envelope/)
  assert.match(html, /Manual overrides and assessment observations remain under your control/)
  assert.match(html, /Return To Job/)
  assert.doesNotMatch(html, /target="_blank"/)
  assert.doesNotMatch(html, /<iframe|jobId=|postMessage|window\.opener/)
  assert.doesNotMatch(render(LayoutWorkspace, { jobId: 'preview' }), /<a /)
})

test('property header leaves Layout to the persistent shell dock and never fabricates save or progress', () => {
  const job = createAuditJob()
  const html = render(JobContext, { preview: false, state: { status: 'ready', data: job } })
  assert.doesNotMatch(html, /Open job layout|Saved locally|aria-valuenow|<img /)
  assert.match(html, /No property photo/)
  assert.match(html, /Progress not configured/)
  assert.match(html, /<button[^>]*disabled[^>]*aria-label="Take Photos: Job camera capture not available yet"[\s\S]*<button[^>]*disabled[^>]*aria-label="Add Photos: Job photo selection not available yet"/)
})
