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
  // Redesign: canvas palette, floating editors and floor selector, save status, and links from 3D parts to Envelope.
  'src/layout/JobLayoutApp.tsx', 'src/layout/LayoutSaveStatus.tsx', 'src/layout/LayoutSession.ts', 'src/layout/navigation.ts', 'src/components/FloorTabs.tsx',
  'src/components/TextModal.tsx',
  'src/tools/toolDefinitions.ts',
  'src/assets/utilityIcons.ts',
  'src/components/UtilityLabelModal.tsx',
  'src/layout/layoutDocument.ts',
  'vite.config.ts', 'src/main.tsx', 'src/App.tsx', 'src/state/EditorContext.tsx',
  'src/components/Workspace.tsx', 'src/components/LeftToolbar.tsx', 'src/components/LevelModal.tsx', 'src/components/ExportPdfModal.tsx',
  'src/components/WindowModal.tsx', 'src/components/DoorModal.tsx', 'src/components/SlidingGlassDoorModal.tsx',
  'src/types.ts', 'src/state/editorReducer.ts', 'src/components/RectangleModal.tsx', 'src/utils/calculations.ts',
  // Field refinements: Foundation level name.
  'src/constants/floors.ts',
])
const phase5Checkpoint = '56005a47336d80fe592f673e6ed1b15842458e51'
// Pin the complete bytes of explicitly approved seams: the two Phase 9B export seams and the
// Phase 11 HVAC zone layer mount in App.tsx and Hide Zones export option in ExportPdfModal.tsx, plus the Workspace.tsx rectangle label layout (dimensions, shrinking and outside boxes). None is exempted from subsequent protected-map checks.
// Also pin the viewer integration and live tablet orientation handling, print palette, attic copy defaults,
// Open Space option and void subtraction in the map totals.
// Drawing tools, custom path geometry, placement panels and sidebar navigation.
// Field refinements: attic areas on regular levels, raised-ceiling prompt, upright slider labels, Foundation level name.
const approvedExportSources = {
  'src/constants/floors.ts': 'def2c95b1e2d9b16eb8d96cb82ab2118e37a1f1c36059fb39f345fb49c66fc6f',
  'src/layout/JobLayoutApp.tsx': '6d62582c46624c1e2b3d3403d6edac40a3a6e3aeb1d6bf541f6191dca62bb17a',
  'src/layout/LayoutSaveStatus.tsx': '3b11bc80fccf5fdb71aba8d3e908084c5be00881f668e59a2e2fce559e0aa4cd',
  'src/layout/LayoutSession.ts': 'af6da4d67d77405dd7a6ffd32e59a12bb30c27032c85686d0577756d5d873abe',
  'src/layout/navigation.ts': '4b8f02c2930a2c16a460ef7223ea6a35139c8186fad37cb28b2c395acbb9bf94',
  'src/components/FloorTabs.tsx': '54c11328199ab69495cdda1f726153c4e2272b1cc138b932a286ba4f23331fac',
  'src/components/TextModal.tsx': 'a6876748427d407ec55e1ab4693b76bcbc8c5eb17171354beee9fb3799b0cd78',
  'src/tools/toolDefinitions.ts': 'ae4fcb05d6c582fd3f836baac1f7e31f4c88da12efd587ea7642f9e344c6b0a9',
  'src/assets/utilityIcons.ts': 'a3867ad25f8cb5cc0def29661531df2bdc0410e785f563670176e95edcd231e8',
  'src/state/EditorContext.tsx': '1668c295a063913976b0bf8b1b872c1d1834f1c2c9fab8cdc9432f6c1e2c6565',
  'src/components/UtilityLabelModal.tsx': '19da78533012fd478e05d462a9e74742bf7645e41944fc04d252c71343260d2c',
  'src/layout/layoutDocument.ts': '1585ce36f2c6fc2f8df9da9a46a9415d343cfbf040f7d690a9fd58df14e4697c',
  'src/components/RectangleModal.tsx': '271159723d8b118eafa0399d3fce53f6dc0ae200a3898608ca8d28e4991862db',
  'src/components/LevelModal.tsx': 'da0b1ea61ba307b7bb3d8d692b8385a52fc1385c07fcc59b16d76deae6a8cf94',
  'src/utils/calculations.ts': 'e4187375979feee65e3b4b221de8cca2b93952d6450219b1ca37ae4876948458',
  'vite.config.ts': 'a993f6f9d6d1257f3b1c72ab0865e20c1b7bd410422228617c75549e318d962f',
  'src/main.tsx': '810027acb81a9203aed38384c17acfccdd21f76049e55ee6b34679204f312ef9',
  'src/components/LeftToolbar.tsx': '83432112edbd484938eacc0bfda60eb58232bf69a52011e4897ec360fce0096e',
  'src/components/ExportPdfModal.tsx': 'c303a8a92956573caf3291b6bd91367efe8128c6159b029706b23173de7e5839',
  'src/components/Workspace.tsx': 'e47b7bfef89fafd669b8acefda3a9735d0940ac5799d0d149110d98276862c5e',
  'src/components/WindowModal.tsx': '5791a17e6b9510c7a42c48f0e337456c76add0ba27364f07d901bac532a270b6',
  'src/components/DoorModal.tsx': '1e87f4dcdd2ff20ffe88ed2ff52d36b1335d84a06a4c794684bac3fe9ab8c090',
  'src/components/SlidingGlassDoorModal.tsx': '00d7a21ef8c96fbf0972faa284db877d9e721c41177839a72cbb10fc9e5d036c',
  'src/types.ts': 'fac11f1536e325708d4a79fb78631b367ef318939aee0b06d7009e3f2438847e',
  'src/state/editorReducer.ts': '35c17dd925138a6b6fc87a51249dcc116f756eae7aa10c637c64cd472f7c5ee4',
  'src/App.tsx': '076c52bc8fc48eec4374a220fb7614ec6514cf72d7c057f1de9691311853fc8d',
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
  'src/measurements/BuildingMeasurements.ts': '4801d7a0549991e974b10a49fd4a949726f8ae3f620ae739c928851468a799d2',
  'src/measurements/BuildingBridge.ts': 'aa544eda92e47c3bf5e765ccefdb45c88b0639a556ebb498ccae78bc5fe182b2',
  'src/measurements/MeasurementBridge.ts': '19e29e40364ad3c0e8dd9b4d415aa0f2328b4be27d49a9c7e5c94226592bef56',
  'src/measurements/MapDataAdapter.ts': 'd5b1b44b3eb9f71ee07ca06fb7802d85b92640e8f4e8d535bc12eab91768dcf7',
  'src/domain/validation/validateAudit.ts': 'bd2420f829f4d9797c88444069cbfb057e475bc418edfd580cbc447f981785e8',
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
