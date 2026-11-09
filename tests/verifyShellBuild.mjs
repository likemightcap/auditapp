import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const dist = new URL('../dist/', import.meta.url)
const mapBaseline = {
  'assets/index-Cn0aPAM5.css': 'd25aff44034b7ec4218edae352487562d088c51859dcef386b15844e2151f935',
}
const baseline = '39337a5'
const approvedMapSeams = new Set([
  'src/main.tsx', 'src/App.tsx', 'src/state/EditorContext.tsx',
  'src/components/Workspace.tsx', 'src/components/LeftToolbar.tsx', 'src/components/LevelModal.tsx',
])
const phase5Checkpoint = 'aecb279'
const frozenIntegration = execFileSync('git', ['ls-tree', '-r', '--name-only', phase5Checkpoint, '--', 'src/layout', 'src/measurements'],
  { encoding: 'utf8' }).trim().split('\n').filter(file => file !== 'src/layout/navigation.ts')
for (const file of [...approvedMapSeams, ...frozenIntegration]) {
  assert.deepEqual(await readFile(new URL(`../${file}`, import.meta.url)), execFileSync('git', ['show', `${phase5Checkpoint}:${file}`]),
    `Phase 6 changed protected map integration or measurement contracts: ${file}`)
}
const protectedFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', baseline, '--', 'src', 'public', 'assets', 'index.html', 'vite.config.ts'], { encoding: 'utf8' })
  .trim().split('\n').filter((file) => !/^src\/(audit-shell|domain|repositories)\//.test(file) && !approvedMapSeams.has(file))
for (const file of protectedFiles) {
  assert.deepEqual(await readFile(new URL(`../${file}`, import.meta.url)), execFileSync('git', ['show', `${baseline}:${file}`]),
    `Protected source changed outside approved integration seams: ${file}`)
}

for (const [file, expected] of Object.entries(mapBaseline)) {
  const bytes = await readFile(new URL(file, dist))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, `Protected map asset changed: ${file}`)
}

const mapHtml = await readFile(new URL('index.html', dist), 'utf8')
const auditHtml = await readFile(new URL('audit.html', dist), 'utf8')
assert.match(mapHtml, /\.\/assets\/index-[^"]+\.js/)
assert.match(mapHtml, /\.\/assets\/index-Cn0aPAM5\.css/)
assert.doesNotMatch(mapHtml, /audit-assets|audit-root/)
assert.match(auditHtml, /id="audit-root"/)
assert.match(auditHtml, /\.\/audit-assets\/[^"]+\.js/)
assert.match(auditHtml, /\.\/audit-assets\/[^"]+\.css/)
assert.doesNotMatch(auditHtml, /\.\/assets\/|manifest|sw\.js/)

const shellAssets = await readdir(new URL('audit-assets/', dist))
for (const file of shellAssets.filter((file) => file.endsWith('.js'))) {
  const script = await readFile(new URL(`audit-assets/${file}`, dist), 'utf8')
  assert.doesNotMatch(script, /energy-audit-floorplan-project|serviceWorker\.register/)
  assert.doesNotMatch(script, /audit-app-audit-records-test-phase2-browser|Isolated test failure|dashboard-fixture-a|unapproved-profile-metadata/)
  assert.doesNotMatch(script, /ownership-fixture|synthetic source fixture requires|test-only-/)
}
for (const file of ['sw.js', 'manifest.webmanifest']) {
  assert.deepEqual(await readFile(new URL(file, dist)), await readFile(new URL(`../public/${file}`, import.meta.url)),
    `Legacy PWA file changed: ${file}`)
}
console.log('PASS: approved six-file map seam, exact original map CSS, separate document assets, and unchanged protected source/PWA files.')
