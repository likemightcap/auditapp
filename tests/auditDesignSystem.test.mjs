import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { evaluateCompletion } from '../src/domain/validation/completion.ts'
import { presentWorkflowProgress } from '../src/audit-shell/progress.ts'
import { readWorkspacePreference, rememberWorkspace, workspacePreferenceKey } from '../src/audit-shell/workspacePreference.ts'

let server, components, WorkflowNavigation, WorkflowFooter, SubsectionNavigation
test.before(async () => {
  server = await createServer({ configFile: false, plugins: [react()],
    optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null } })
  components = await server.ssrLoadModule('/src/audit-shell/DesignSystem.tsx')
  ;({ WorkflowNavigation, WorkflowFooter } = await server.ssrLoadModule('/src/audit-shell/WorkflowNavigation.tsx'))
  ;({ SubsectionNavigation } = await server.ssrLoadModule('/src/audit-shell/SubsectionNavigation.tsx'))
})
test.after(async () => { await server?.close() })
const render = (component, props) => renderToStaticMarkup(createElement(component, props))

test('unconfigured progress never becomes a percentage, a completion check, or an estimate', () => {
  const progress = presentWorkflowProgress(null)
  assert.equal(progress.profile, null)
  assert.ok(Object.values(progress.sections).every(item => item.state === 'not_configured' && item.percentage === null))
  for (const ring of [true, false]) {
    const html = render(components.AuditProgress, { progress: progress.overall, ring })
    assert.match(html, /Progress not configured/)
    assert.doesNotMatch(html, /aria-valuenow|role="progressbar"|57%|remaining/)
  }
})
test('presentation consumes existing policy counts, keeping HVAC and DHW requirements distinct', () => {
  const job = createAuditJob()
  const evaluation = evaluateCompletion(job, { id: 'isolated-test-policy', version: 4, requirement: () => null })
  evaluation.modules.hvac = { status: 'complete', applicableRequired: 1, satisfied: 1, undeterminedRequired: 0, percentage: 100 }
  evaluation.modules.dhw = { status: 'in_progress', applicableRequired: 3, satisfied: 1, undeterminedRequired: 0, percentage: 33 }
  const progress = presentWorkflowProgress(evaluation)
  assert.deepEqual(progress.profile, { id: 'isolated-test-policy', version: 4 })
  assert.deepEqual(progress.sections['hvac-dhw'], { state: 'incomplete', percentage: 50 })
  assert.equal(progress.sections.review.state, 'not_configured', 'Review has no implemented completion policy')
  evaluation.modules.dhw.undeterminedRequired = 1
  evaluation.modules.dhw.percentage = null
  evaluation.modules.dhw.status = 'needs_attention'
  assert.deepEqual(presentWorkflowProgress(evaluation).sections['hvac-dhw'], { state: 'attention', percentage: null })
  evaluation.modules.job = { status: 'complete', applicableRequired: 1, satisfied: 1, undeterminedRequired: 0, percentage: 100 }
  evaluation.modules.utilities = { status: 'not_started', applicableRequired: 2, satisfied: 0, undeterminedRequired: 0, percentage: 0 }
  assert.deepEqual(presentWorkflowProgress(evaluation).sections.job, { state: 'incomplete', percentage: 33 },
    'Job includes its Utility Bills subsection, not just the engine job module')
})
test('progress and requirement components expose text equivalents and reject invalid percentages', () => {
  for (const state of ['not_configured', 'incomplete', 'complete', 'attention', 'not_applicable']) {
    const html = render(components.StatusMarker, { state, compact: true })
    assert.match(html, /audit-sr-only/)
    assert.match(html, new RegExp(`data-state="${state}"`))
  }
  for (const state of ['optional', 'required_unanswered', 'required_satisfied', 'not_configured', 'not_applicable']) {
    assert.match(render(components.RequirementMarker, { state }), new RegExp(`data-requirement="${state}"`))
  }
  for (const percentage of [-1, 101, NaN, Infinity]) {
    assert.throws(() => render(components.AuditProgress, { progress: { state: 'incomplete', percentage } }), /between 0 and 100/)
  }
  assert.match(render(components.AuditProgress, { progress: { state: 'incomplete', percentage: 0 } }), /aria-valuenow="0"/)
})
test('workflow has seven freely reachable stable routes and clear future placeholders', () => {
  const progress = presentWorkflowProgress(null)
  const html = render(WorkflowNavigation, { jobId: 'opaque/id', section: 'building', progress })
  assert.equal((html.match(/class="audit-workflow-step"/g) ?? []).length, 7)
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
  for (const section of ['job', 'building', 'envelope', 'hvac-dhw', 'testing', 'layout', 'review']) {
    assert.match(html, new RegExp(`href="#/jobs/opaque%2Fid/${section}"`))
  }
  assert.equal((html.match(/Planned workspace<\/span>/g) ?? []).length, 1)
  const start = render(WorkflowFooter, { jobId: 'job', section: 'job', progress })
  const end = render(WorkflowFooter, { jobId: 'job', section: 'review', progress })
  assert.match(start, /Step 1 of 7/); assert.match(start, /disabled/); assert.match(start, /Next: Building/)
  assert.match(end, /Step 7 of 7/); assert.match(end, /End of workflow/)
})
test('shared subsection arrows disable at the boundaries and control the module panel', () => {
  const items = [
    { id: 'first', navLabel: 'First', icon: 'job' },
    { id: 'middle', navLabel: 'Middle', icon: 'home' },
    { id: 'last', navLabel: 'Last', icon: 'notebook' },
  ]
  for (const [index, item] of items.entries()) {
    const html = render(SubsectionNavigation, { items, selected: item.id, onSelect() {}, panelId: 'module-panel' })
    for (const [direction, disabled] of [['Previous', index === 0], ['Next', index === items.length - 1]]) {
      const button = html.match(new RegExp(`<button[^>]*aria-label="${direction} subsection"[^>]*>`))?.[0]
      assert.ok(button)
      assert.match(button, /aria-controls="module-panel"/)
      assert.equal(/\bdisabled=""/.test(button), disabled)
    }
  }
})
test('workspace preference retains independent subsection IDs and never stores audit observations', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const a = 'job/a?#', b = 'job-b'
  rememberWorkspace(storage, a, 'building', { job: 'property', building: 'foundation' })
  rememberWorkspace(storage, a, 'envelope', { envelope: 'floors' })
  rememberWorkspace(storage, b, 'hvac-dhw', { 'hvac-dhw': 'water' })
  assert.deepEqual(readWorkspacePreference(storage, a), {
    section: 'envelope', subsections: { job: 'property', building: 'foundation', envelope: 'floors' },
  })
  test('contextual navigation defaults to one shared accessible component, retaining subsection IDs and status labels', () => {
    const items = [
      { id: 'customer', navLabel: 'Customer', icon: 'users' },
      { id: 'notes', navLabel: 'Notes', icon: 'notebook', status: 'attention' },
    ]
    const html = render(SubsectionNavigation, { items, selected: 'notes', onSelect() {}, panelId: 'job-panel' })
    assert.match(html, /audit-contextual-navigation/)
    assert.doesNotMatch(html, /is-stacked|<select/)
    assert.equal((html.match(/role="tab"/g) ?? []).length, 2)
    assert.equal((html.match(/tabindex="0"/g) ?? []).length, 1)
    assert.match(html, /id="job-panel-tab-notes"[^>]*data-subsection="notes"[^>]*aria-selected="true"/)
    assert.match(html, /aria-controls="job-panel"/)
    assert.match(html, /Progress not configured/)
    assert.match(html, /Attention required/)
    assert.throws(() => render(SubsectionNavigation, { items, selected: 'unknown', onSelect() {}, panelId: 'job-panel' }), /Unknown subsection/)
  })
  test('workflow geometry has one link per shape and preserves real configured completion states', () => {
    const progress = presentWorkflowProgress(null)
    progress.sections.job = { state: 'complete', percentage: 100 }
    const html = render(WorkflowNavigation, { jobId: 'demo', section: 'building', progress })
    assert.equal((html.match(/class="audit-workflow-item"/g) ?? []).length, 7)
    assert.match(html, /data-state="complete"/)
    assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
    assert.doesNotMatch(html, /--audit-step-order/)
    const heading = render(components.PanelHeading, { icon: 'envelope', title: 'Attics & Ceilings' })
    assert.match(heading, /<h2>/)
    assert.match(heading, /Progress not configured/)
  })
  assert.equal(readWorkspacePreference(storage, b).section, 'hvac-dhw')
  assert.deepEqual([...values.keys()], [workspacePreferenceKey(a), workspacePreferenceKey(b)])
  values.set(workspacePreferenceKey(a), '{"section":"building","subsections":{"building":"invalid"}}')
  assert.throws(() => readWorkspacePreference(storage, a), /Invalid saved building subsection/)
  assert.throws(() => rememberWorkspace(storage, a, 'job'), /Invalid/, 'Malformed preferences are not silently discarded')
  assert.throws(() => readWorkspacePreference({ getItem() { throw new Error('Blocked') } }, a), /Blocked/)
})
