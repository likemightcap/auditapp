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
  assert.doesNotMatch(html, /Change job|Local record loaded|audit-property-toolbar|Take Photos|Add Photos/)
  const withError = render(JobContext, {
    preview: false, state: { status: 'ready', data: job },
    saveFeedback: { state: 'error', label: 'Not saved - review edits' },
  })
  assert.match(withError, /data-save-state="error" role="status">Not saved - review edits/)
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

test('Layout shows a read-only loading state and separate editor, model and scan actions', () => {
  const props = { repository: {}, opening: false, onOpen() {} }
  const html = render(LayoutWorkspace, { ...props, jobId: 'example-job' })
  assert.match(html, /Loading saved Home Layout/)
  assert.match(html, /<button[^>]*>.*Open Home Layout<\/button>/)
  assert.match(html, /<button[^>]*disabled[^>]*>.*Open 3D Model<\/button>/)
  assert.match(html, /<button[^>]*disabled[^>]*>.*Scan Paper Layout.*Coming later/)
  assert.doesNotMatch(html, /<iframe|<img|href=|<canvas/)
  assert.match(render(LayoutWorkspace, { ...props, jobId: 'preview' }), /Choose a saved job first/)
})

test('property header leaves Layout to the persistent shell dock and never fabricates save or progress', () => {
  const job = createAuditJob()
  const html = render(JobContext, { preview: false, state: { status: 'ready', data: job } })
  assert.doesNotMatch(html, /Open job layout|Saved locally|aria-valuenow|<img /)
  assert.match(html, /No property photo/)
  assert.match(html, /Progress not configured/)
  assert.doesNotMatch(html, /audit-photo-action/)
})
