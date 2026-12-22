import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const dist = new URL('../dist/', import.meta.url)
const mapBaseline = {
  'assets/index-Cn0aPAM5.css': 'd25aff44034b7ec4218edae352487562d088c51859dcef386b15844e2151f935',
}
const baseline = '23c3342151817a595e49f36919ad01fccabd897c'
const approvedMapSeams = new Set([
  'src/components/TextModal.tsx',
  'src/tools/toolDefinitions.ts',
  'src/assets/utilityIcons.ts',
  'src/components/UtilityLabelModal.tsx',
  'src/layout/layoutDocument.ts',
  'vite.config.ts', 'src/main.tsx', 'src/App.tsx', 'src/state/EditorContext.tsx',
  'src/components/Workspace.tsx', 'src/components/LeftToolbar.tsx', 'src/components/LevelModal.tsx', 'src/components/ExportPdfModal.tsx',
  'src/components/WindowModal.tsx', 'src/components/DoorModal.tsx', 'src/components/SlidingGlassDoorModal.tsx',
  'src/types.ts', 'src/state/editorReducer.ts', 'src/components/RectangleModal.tsx', 'src/utils/calculations.ts',
])
const phase5Checkpoint = '56005a47336d80fe592f673e6ed1b15842458e51'
// Pin the complete bytes of explicitly approved seams: the two Phase 9B export seams and the
// Phase 11 HVAC zone layer mount in App.tsx and Hide Zones export option in ExportPdfModal.tsx, plus the Workspace.tsx rectangle label layout (dimensions, shrinking and outside boxes). None is exempted from subsequent protected-map checks.
// Also pin the viewer integration and live tablet orientation handling, print palette, attic copy defaults,
// Open Space option and void subtraction in the map totals.
// Drawing tools, custom path geometry, placement panels and sidebar navigation.
const approvedExportSources = {
  'src/components/TextModal.tsx': '783016a3a6c93fcd631e1b3a6afa5308b33566c20b9ff20225fd0b3b55f87106',
  'src/tools/toolDefinitions.ts': 'ae4fcb05d6c582fd3f836baac1f7e31f4c88da12efd587ea7642f9e344c6b0a9',
  'src/assets/utilityIcons.ts': 'a3867ad25f8cb5cc0def29661531df2bdc0410e785f563670176e95edcd231e8',
  'src/state/EditorContext.tsx': '1668c295a063913976b0bf8b1b872c1d1834f1c2c9fab8cdc9432f6c1e2c6565',
  'src/components/UtilityLabelModal.tsx': '96b54844eca00d64b3054ac42c260ab9e3c1664aaf058a82297cf14f237c4fda',
  'src/layout/layoutDocument.ts': 'e3782203e3270a48279d6adbc3563c48a51461296abddd467fbed74da7590e63',
  'src/components/RectangleModal.tsx': '966fb6237cd081e6c383f2f72c80328e939aa8c954b285152900334c98191659',
  'src/components/LevelModal.tsx': 'da0b1ea61ba307b7bb3d8d692b8385a52fc1385c07fcc59b16d76deae6a8cf94',
  'src/utils/calculations.ts': 'df6cd0d04882410fe2d288f0bad30ef97e3a0f66f276f3a700947db58a935316',
  'vite.config.ts': 'b2719c9fd5e825aea6bcd831724b05ca4d4e35090c2d5624ac1f448fa98e89c0',
  'src/main.tsx': '5bb343fb5549087781d645bb3ee8b8b3e8e4f0d4acbed9054a6ca8d1634e9e8b',
  'src/components/LeftToolbar.tsx': '1d590af221ec9437f081ee591eeb2d63b4e9a4e34fd79785651636af30d8149b',
  'src/components/ExportPdfModal.tsx': '2ce7f3777655ee69dfce63d5761516a05b73a9b939551ababcc37e66aece1c2a',
  'src/components/Workspace.tsx': '74a8d3de848e8e5c7ea81c99bc8a68c82eba81a59586842e8622a6b858b2a685',
  'src/components/WindowModal.tsx': 'aa39c930d8e8a4635e4241aa9eafe78a02786099149be747b9f388a518654a24',
  'src/components/DoorModal.tsx': 'b95d6a6527854713272a95b145f8df1246956a5448e08b407eea209388adb2b5',
  'src/components/SlidingGlassDoorModal.tsx': 'd4219f048c7aeeb26ab9b9398b5f0bdf746051701b79757b7c7f6e032b32d834',
  'src/types.ts': 'fac11f1536e325708d4a79fb78631b367ef318939aee0b06d7009e3f2438847e',
  'src/state/editorReducer.ts': '8158a9db8dce20c5d31a448e6fe3bdd8dde4155f98aaacd96fc8d72b3d08252f',
  'src/App.tsx': '5e8957f9f5a9294b132d987d5e712a93735a5b77ea8a32330243c9f46eba2d74',
}
const approvedMeasurements = new Set(['src/measurements/model.ts', 'src/measurements/MapDataAdapter.ts', 'src/measurements/MeasurementBridge.ts'])
const frozenIntegration = execFileSync('git', ['ls-tree', '-r', '--name-only', phase5Checkpoint, '--', 'src/layout', 'src/measurements'],
  { encoding: 'utf8' }).trim().split('\n').filter(file => !approvedMeasurements.has(file))
for (const file of [...approvedMapSeams, ...frozenIntegration]) {
  const source = await readFile(new URL(`../${file}`, import.meta.url))
  if (Object.hasOwn(approvedExportSources, file)) {
    assert.equal(createHash('sha256').update(source).digest('hex'), approvedExportSources[file],
      `Protected export seam changed: ${file}`)
  } else {
    assert.deepEqual(source, execFileSync('git', ['show', `${phase5Checkpoint}:${file}`]),
      `Protected map integration changed: ${file}`)
  }
}
const buildingPolishBaseline = {
  'src/measurements/BuildingMeasurements.ts': 'e139b408656985dee90199cb0141f1e34913970f6189c1644716fa04f9052c7a',
  'src/measurements/BuildingBridge.ts': 'aa544eda92e47c3bf5e765ccefdb45c88b0639a556ebb498ccae78bc5fe182b2',
  'src/measurements/MeasurementBridge.ts': '19e29e40364ad3c0e8dd9b4d415aa0f2328b4be27d49a9c7e5c94226592bef56',
  'src/measurements/MapDataAdapter.ts': 'cfb7b788dab214e03a735ffa0638d72d3f860c07e9403b61ae5de8cbc4b2141d',
  'src/domain/validation/validateAudit.ts': 'ca568ac19c1f211f0fe74167a2f84be0f1cde7ba630c35be28f9a0f4bec599bb',
  'src/audit-shell/job-info/JobSession.ts': '2724f809f26c8dd88abcbcba403d2f9a24d54f69b8bc2a036d5058757610ec72',
}
for (const [file, hash] of Object.entries(buildingPolishBaseline)) {
  assert.equal(createHash('sha256').update(await readFile(new URL(`../${file}`, import.meta.url))).digest('hex'), hash,
    `Building polish changed calculations, validation, or autosave: ${file}`)
}
const protectedFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', baseline, '--', 'src', 'public', 'assets', 'index.html', 'vite.config.ts'], { encoding: 'utf8' })
  .trim().split('\n').filter((file) => !/^src\/(audit-shell|domain|repositories)\//.test(file) && !approvedMapSeams.has(file))
for (const file of protectedFiles) {
  const original = execFileSync('git', ['show', `${baseline}:${file}`])
  // These deployment files have explicit contracts below; map code, styles and assets stay pinned.
  if (['index.html', 'public/sw.js', 'public/manifest.webmanifest'].includes(file)) continue
  assert.deepEqual(await readFile(new URL(`../${file}`, import.meta.url)), original,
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
const landingScript = /<script>([\s\S]*?)<\/script>/.exec(mapHtml)?.[1]
assert.ok(landingScript)
const navigate = new Function('location', landingScript)
for (const [pathname, hash, expected] of [
  ['/auditapp/', '', './audit.html'],
  ['/auditapp/', '#/jobs/sample/building', './audit.html#/jobs/sample/building'],
  ['/auditapp/', '#/audit-layout/sample', undefined],
  ['/auditapp/index.html', '#/audit-layout/sample', undefined],
  ['/auditapp/index.html', '', undefined],
]) {
  let target
  navigate({ pathname, hash, search: '', replace: url => { target = url } })
  assert.equal(target, expected)
}
assert.match(auditHtml, /id="audit-root"/)
assert.match(auditHtml, /\.\/audit-assets\/[^"]+\.js/)
assert.match(auditHtml, /\.\/audit-assets\/[^"]+\.css/)
assert.doesNotMatch(auditHtml, /\.\/assets\//)
assert.match(auditHtml, /rel="manifest" href="\.\/manifest\.webmanifest"/)

const shellAssets = await readdir(new URL('audit-assets/', dist))
for (const file of shellAssets.filter((file) => file.endsWith('.js'))) {
  const script = await readFile(new URL(`audit-assets/${file}`, dist), 'utf8')
  assert.doesNotMatch(script, /energy-audit-floorplan-project/)
  assert.doesNotMatch(script, /audit-app-audit-records-test-phase2-browser|Isolated test failure|dashboard-fixture-a|unapproved-profile-metadata/)
  assert.doesNotMatch(script, /ownership-fixture|synthetic source fixture requires|test-only-/)
}
for (const file of ['sw.js', 'manifest.webmanifest']) {
  assert.deepEqual(await readFile(new URL(file, dist)), await readFile(new URL(`../public/${file}`, import.meta.url)),
    `Published PWA file differs from source: ${file}`)
}
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', dist), 'utf8'))
assert.deepEqual([manifest.id, manifest.scope, manifest.start_url], ['./', './', './audit.html'])
for (const { src } of manifest.icons) await readFile(new URL(src, dist))
const worker = await readFile(new URL('sw.js', dist), 'utf8')
assert.doesNotMatch(worker, /skipWaiting|clients\.claim|indexedDB/)
assert.match(worker, /"\.\/audit\.html"/)
assert.match(worker, /"\.\/index\.html"/)
console.log('PASS: frozen map integration, exact original map CSS, separate entry points and assets, and non-forcing PWA updates.')
