import * as T from 'three'
import { intersection } from 'polyclip-ts'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { cutColors, isFraming, modelMaterial } from './materials.js'
const $ = (s) => document.getElementById(s),
  all = (s) => [...document.querySelectorAll(s)]
const icons = {
  cube: 'M12 2 2.8 7v10l9.2 5 9.2-5V7z M2.8 7l9.2 5 9.2-5 M12 12v10',
  layers: 'M12 2 2 7l10 5 10-5z M2 12l10 5 10-5M2 17l10 5 10-5',
  section: 'M4 5h16v14H4z M12 2v20 M12 8l3-3m-3 8 8-8m-8 13 8-8m-4 9 4-4',
  heat: 'M10 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M13 9v8 M3 7h3 M4 11h2 M18 5h3 M18 9h2',
  plan: 'M3 3h18v18H3zM3 12h5m4 0h9M13 3v9m-4 5v4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v6m0-10v.6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  plus: 'M5 12h14 M12 5v14',
  minus: 'M5 12h14',
  home: 'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
  fit: 'M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5M14.6 12a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 1 1 5.2 0',
  open: 'M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M14 4h6v6M20 4l-9 9',
  x: 'M5 5l14 14M19 5 5 19',
  down: 'M6 9l6 6 6-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  tag: 'M3 3h9l10 10-9 9L3 12z M9 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  eye: 'M2 12q10-15 20 0-10 15-20 0z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  off: 'M4 4l16 16M3 9l-1 3q5 8 13 7m6-4 1-3q-5-8-13-7',
  roof: 'M2 14 9 5l7-2 6 9-8 4L9 5M2 14l12 2M5 15v3l9 2 6-3v-4',
  attic: 'M2 14l9-9 11 9M4 12v6h16v-6M7 15h10',
  floor: 'M2 11l10-5 10 5-10 5-10-5zM2 11v3l10 5 10-5v-3 M12 16v3',
  garage: 'M2 20V9l10-6 10 6v11zM6 20V10h12v10m-12-7h12M6 16h12',
  foundation: 'M3 8h18v12H3zM2 5h20M3 14h18M9 9v5M15 14v6',
  reset: 'M4 11a8 8 0 1 1 2 7M4 4v7h7',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  file: 'M5 2h9l5 5v15H5zM14 2v6h5M9 14l-2 2 2 2m6-4 2 2-2 2',
}
const I = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[k] + '"/></svg>'
const views = [
  ['Exterior', 'cube'],
  ['Exploded', 'layers'],
  ['Section', 'section'],
  ['Thermal', 'heat'],
]
// The downloadable document runs this same controller, without an editor or network.
const snapshot = ASSETS.mode === 'snapshot'
const data = ASSETS.data
const bounds = data.box
const safe = (str) => String(str).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const plans = data.floorNames
const layers = data.layers.map((l) => [l.id, safe(l.name), l.icon, l.size, l.groups])
const [windows, doors, skylights] = data.counts
const overview = [
  ['Front direction', data.front],
  ['Conditioned area', data.area],
  ['Volume', data.volume],
  ['Windows', windows],
  ['Doors', doors],
  ['Skylights', skylights],
]
const thermalRows = [
  ['Floor over garage', data.overGarage],
  ['Shared garage walls', data.shared],
  ['Flat ceiling', data.flat],
  ['Floor over crawlspace', data.overCrawl],
  ['Exposed floors', data.exposed],
].filter((row) => row[1] !== '0 ft²')
const info = {
  all: ['House summary', overview, safe(data.description)],
  section: [
    'Moving section',
    thermalRows,
    'Move the cut through the building. With all layers visible, the orange line traces the inferred thermal boundary.',
  ],
  thermal: [
    'Thermal boundary',
    thermalRows,
    'The colored shell follows the conditioned spaces. Actual insulation is unverified.',
  ],
  ...Object.fromEntries(data.layers.map((l) => [l.id, [safe(l.name), l.rows, l.detail]])),
}
const frontCut = () =>
  data.garageBounds
    ? Math.min(data.garageBounds.Y - 0.1, data.garageBounds.y + data.garageBounds.d * 0.135)
    : bounds.cy
const sideCut = () =>
  data.pins.find((p) => p.mode === 'top' && p.title !== 'Flat ceiling')?.position[0] ?? bounds.cx
const start = Object.fromEntries(layers.map((l) => [l[0], true]))
let shown = { ...start },
  isolated = '',
  mode = 0,
  tags = true,
  preset = 'Front',
  spacing = 1,
  cut = frontCut(),
  axis = 'z'
const toBytes = (s) => Uint8Array.from(atob(s), (a) => a.charCodeAt(0))
const dl = (binary, fn, txt, desc, icon = 'cube') => {
  const link = document.createElement('a')
  link.download = fn
  link.href = URL.createObjectURL(
    new Blob([binary], { type: fn.endsWith('glb') ? 'model/gltf-binary' : 'text/html' }),
  )
  link.innerHTML = I(icon) + '<span>' + txt + '<small>' + desc + '</small></span>' + I('download')
  $('downloads').append(link)
}
const gb = toBytes(ASSETS.house),
  hb = toBytes(ASSETS.thermal || '')
if (!snapshot) {
  const orig = '<!doctype html>\n' + document.documentElement.outerHTML
  const basename = data.title.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) || 'layout'
  dl(gb, basename + '.glb', 'House model', 'GLB · separate story and roof groups')
  if (data.hasEnvelope)
    dl(hb, basename + '-envelope.glb', 'Thermal boundary', 'GLB · color-coded contact surfaces', 'heat')
  dl(orig, basename + '.html', 'Offline viewer', 'HTML · interactive 3D models and source plans', 'file')
}
document.title = data.title + ' · Building model'
document.querySelector('.brand h1').textContent = data.title
document.querySelector('.brand .sub').textContent = data.area + ' conditioned'
$('measurements').innerHTML =
  '<h3>Home Layout measurements</h3><dl>' +
  [...overview, ...thermalRows].map(([k, v]) => '<dt>' + k + '</dt><dd>' + safe(v) + '</dd>').join('') +
  '</dl>'
$('warnings').innerHTML = data.warnings.map((w) => '<p>' + safe(w) + '</p>').join('')
$('planCaption').textContent = 'Current 2D layout. The bottom edge faces ' + data.front + '.'
if (!snapshot && parent !== window) {
  $('returnJob').hidden = false
  $('returnJob').onclick = () => parent.postMessage({ type: 'home-layout-return-job' }, '*')
  $('back').hidden = false
  const close = () => parent.postMessage({ type: 'home-layout-close-3d' }, '*')
  $('back').onclick = close
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key === 'Escape' &&
        !document.querySelector('dialog[open]') &&
        !document.body.classList.contains('open') &&
        $('cameraMenu').hidden
      )
        close()
    },
    true,
  )
}
all('[data-i]').forEach((b) => b.insertAdjacentHTML('afterbegin', I(b.dataset.i)))
$('camera').insertAdjacentHTML('afterbegin', I('camera'))
$('camera').insertAdjacentHTML('beforeend', I('down'))
$('modes').innerHTML = views
  .map(([a, b], i) => '<button data-mode="' + i + '">' + I(b) + a + '</button>')
  .join('')
$('planTabs').innerHTML = plans
  .map((a, i) => '<button data-plan="' + i + '">' + safe(a) + '</button>')
  .join('')
function plan(n) {
  const photo = $('original')
  photo.alt = ASSETS.plans[n] ? plans[n] + ' map open in Home Layout' : 'Plan unavailable for ' + plans[n]
  if (ASSETS.plans[n]) photo.src = ASSETS.plans[n]
  else photo.removeAttribute('src')
  all('[data-plan]').forEach((b) => b.classList.toggle('active', +b.dataset.plan === n))
}
function dialog(key) {
  if (key === 'plans') plan(data.layers.find((l) => l.id === isolated)?.plan ?? data.active)
  $(key).showModal()
}
all('[data-dialog]').forEach((b) => (b.onclick = () => dialog(b.dataset.dialog)))
all('[data-plan]').forEach((b) => (b.onclick = () => plan(+b.dataset.plan)))
all('dialog').forEach((d) => {
  d.querySelector('button.x').onclick = () => d.close()
  d.onclick = (e) => {
    if (e.target === d) d.close()
  }
})
const embedded = !snapshot && parent !== window
const swatches = {
  Batt: '#f2a9b8', Blown: '#f6d9dc', Cellulose: '#a8a196', SprayFoam: '#eedd9c', RigidFoam: '#8fc4dc', MineralWool: '#b3a47c',
}
const linkButton = (link, text) =>
  embedded && data.linked && link
    ? '<button class="auditLink" data-subsection="' + safe(link.subsection) + '" data-path="' + safe(link.path ?? '') + '">' + text + I('open') + '</button>'
    : ''
function bindLinks(root) {
  root.querySelectorAll('.auditLink').forEach((b) => {
    b.onclick = () =>
      parent.postMessage({ type: 'home-layout-open-audit', subsection: b.dataset.subsection, path: b.dataset.path }, '*')
  })
}
const basis = (known, text) => {
  const label = !known ? 'Assumed' : text.includes('assumed)') ? 'Partial' : 'Recorded'
  return '<i class="basis' + (label === 'Recorded' ? '' : ' assumed') + '">' + label + '</i>'
}
// The tag already says so when a whole line is assumed. Partial lines keep the note beside the missing value.
const describe = (known, text) => '<span>' + safe(known ? text : text.replace(/ \(assumed\)/g, '')) + '</span>' + basis(known, text)
function assemblyCard(a) {
  return '<article class="assembly"><h3>' + safe(a.title) + '</h3>' +
    '<p><span class="chip" style="background:#d9a968"></span>' + describe(a.recorded.framing, a.framing) + '</p>' +
    '<p><span class="chip" style="background:' + (swatches[a.material] ?? '#fff') + '"></span>' + describe(a.recorded.insulation, a.insulation) + '</p>' +
    (a.note ? '<small>' + safe(a.note) + '</small>' : '') +
    linkButton(a.link, a.link.path ? 'Open in Envelope' : 'Enter in Envelope') + '</article>'
}
function readout() {
  const key = mode === 3 ? 'thermal' : isolated || (mode === 2 ? 'section' : 'all')
  const [title, rows, words] = info[key]
  $('information').innerHTML =
    '<h2>' +
    title +
    '</h2>' +
    (rows.length
      ? '<dl>' + rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + safe(v) + '</dd>').join('') + '</dl>'
      : '') +
    '<p>' +
    words +
    '</p><button id="learn">Model notes ' +
    I('arrow') +
    '</button>'
  $('learn').onclick = () => dialog('notes')
  const parts = mode === 3 ? [] : data.assemblies.filter((a) => (isolated ? a.layers.includes(isolated) : mode === 1 || mode === 2))
  $('assemblies').hidden = !parts.length
  $('assemblies').innerHTML = parts.length
    ? '<h2>Framing and insulation</h2>' + parts.map(assemblyCard).join('')
    : ''
  bindLinks($('assemblies'))
  $('tip').innerHTML =
    I('info') +
    '<span>' +
    (mode === 3
      ? 'Choose Underside to inspect the floors below conditioned spaces.'
      : 'Select a layer to isolate it. Use the eye to show or hide it.') +
    '</span>'
}
const state = (b, v) => b.setAttribute('aria-pressed', v ? 'true' : 'false')
function panel() {
  all('[data-mode]').forEach((b) => state(b, +b.dataset.mode === mode))
  $('leftTitle').textContent = mode === 3 ? 'Surface key' : 'Building layers'
  $('layerList').hidden = $('all').hidden = mode === 3
  $('key').hidden = mode !== 3
  $('levels').innerHTML = I('layers') + (mode === 3 ? 'Key' : 'Layers')
  if (mode === 3) {
    const keys = [
      ['OuterWall', 'f3c880', 'Exterior surfaces'],
      ['ToAttic', 'ef943a', 'Flat ceiling', data.flat],
      ['Vault', 'e5984b', 'Sloped ceiling'],
      ['ToAtticWall', 'bd7256', 'Attic & knee walls'],
      ['ToGarage', 'd75a36', 'Garage contact'],
      ['ToCrawl', '248f89', 'Below floor'],
      ['ToGround', '9e8862', 'Base / ground'],
      ['Cantilever', 'b2527c', 'Exposed floors', data.exposed],
      ['BoundaryGlass', '3382aa', 'Windows & skylights'],
      ['BoundaryDoor', '9e552c', 'Doors'],
      ['Access', '9c4683', 'Attic & knee wall access'],
    ]
      .filter((k) => data.materials.includes(k[0]))
      .map((k) => k.slice(1))
    $('key').innerHTML =
      keys
        .map(
          ([c, k, v]) =>
            '<div class="keyitem"><i style="background:#' +
            c +
            '"></i>' +
            k +
            (v ? '<span>' + v + '</span>' : '') +
            '</div>',
        )
        .join('') + '<button id="upside">Above</button><button id="downside">Underside</button>'
    $('downside').onclick = () => chooseCam('Underside')
    $('upside').onclick = () => chooseCam('Front')
  } else {
    $('layerList').innerHTML = layers
      .map(
        ([id, title, icon, n]) =>
          '<div class="row ' +
          (isolated === id ? 'chosen ' : '') +
          (shown[id] ? '' : 'hidden') +
          '"><button class="part" data-part="' +
          id +
          '" aria-pressed="' +
          (id === isolated) +
          '" title="' +
          (id === isolated ? 'Return to all layers' : 'Isolate ' + title.toLowerCase()) +
          '">' +
          I(icon) +
          title +
          (n ? '<span class="amt">' + n + ' ft²</span>' : '') +
          '</button><button class="eye" data-eye="' +
          id +
          '" aria-label="' +
          (shown[id] ? 'Hide ' : 'Show ') +
          title.toLowerCase() +
          '">' +
          I(shown[id] ? 'eye' : 'off') +
          '</button></div>',
      )
      .join('')
    all('.part').forEach(
      (b) => (b.onclick = () => isolate(isolated === b.dataset.part ? '' : b.dataset.part)),
    )
    all('.eye').forEach((b) => (b.onclick = () => toggle(b.dataset.eye)))
  }
  $('selection').hidden = true
  readout()
}
let scene, camera, controls, renderer, house, shell, ground, grid, sun, cap, site
const tablet = matchMedia('(pointer: coarse) and (max-width: 1366px)')
let width = 0,
  height = 0,
  dirty = false,
  changing = false,
  canRender = false
const FT = 0.3048,
  vec = (...a) => new T.Vector3(...a),
  world = (x, y, h) => vec(x - bounds.cx, h, y - bounds.cy)
const dirMap = {
  Above: [0.6, 1.3, 1],
  Front: [0.57, 0.57, 1],
  Rear: [-0.57, 0.56, -1],
  North: [-1, 0.18, 0],
  South: [1, 0.18, 0],
  West: [0, 0.17, 1],
  East: [0, 0.17, -1],
  Plan: [0, 1, 0.0001],
  Underside: [-0.56, -0.85, 1],
  Section: [0.28, 0.27, 1],
  Side: [1, 0.19, 0.21],
}
const concealed = []
let heatTrace,
  gradeFill,
  traceEnabled = true
const shift = data.shifts
const distance = Math.max(150, Math.max(bounds.w, bounds.d) * 2)
const heading = ((data.orient - 6) * Math.PI) / 4
// Plan bottom is the selected front bearing. Camera azimuth is measured from +Z.
for (const [name, bearing] of [
  ['North', 0],
  ['East', 2],
  ['South', 4],
  ['West', 6],
]) {
  const a = ((bearing - data.orient) * Math.PI) / 4
  dirMap[name] = [-Math.sin(a), 0.17, Math.cos(a)]
}
const plane = new T.Plane()
const layerOf = (o) => {
  while (o?.parent && o.parent !== house && o.parent !== shell) o = o.parent
  return o.name
}
const load = (b) => new GLTFLoader().parseAsync(b.buffer, '').then((r) => r.scene)
function invalidate() {
  if (snapshot || dirty || !canRender) return
  dirty = true
  requestAnimationFrame(draw)
}
function draw() {
  dirty = false
  controls.update()
  camera.updateMatrixWorld()
  $('ruler').style.width = (scaleLength() * height * camera.zoom) / 100 + 'px'
  $('scaleNumber').textContent = scaleLength() + ' ft'
  compass()
  labels()
  renderScene()
}
function renderScene() {
  // Changing canvas dimensions clears its pixels. Do it only once, immediately
  // before drawing the new frame, even when rotation triggers several resizes.
  const ratio = snapshot ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  const canvas = renderer.domElement
  if (
    canvas.width !== Math.floor(width * ratio) ||
    canvas.height !== Math.floor(height * ratio) ||
    renderer.getPixelRatio() !== ratio
  ) {
    renderer.setDrawingBufferSize(width, height, ratio)
  }
  renderer.render(scene, camera)
}
function scaleLength() {
  const p = (height * camera.zoom) / 100
  return [1, 2, 5, 10, 20, 50].find((v) => p * v > 53) || 50
}
function axisVector() {
  return camera.position.clone().sub(controls.target).normalize()
}
function compass() {
  const v = axisVector(),
    a = Math.atan2(v.x, v.z) - heading
  const pt = (x, y) => 'transform="translate(' + x + ' ' + y + ')"'
  const chars = ['N', 'E', 'S', 'W']
    .map((c, i) => {
      const q = a + (i * Math.PI) / 2
      return '<text ' + pt(-34 * Math.cos(q), -34 * Math.sin(q)) + '>' + c + '</text>'
    })
    .join('')
  $('dial').innerHTML =
    chars +
    '<g transform="rotate(' +
    (-90 + (a * 180) / Math.PI) +
    ')"><path d="M0 -24 6 1H-6Z" fill="#c2512d" stroke="#c2512d"/><path d="M0 24 6 1H-6Z" fill="#024c3e"/><circle r="2" fill="white"/></g>'
}
function fits() {
  if (!house) return
  const vs = vec(),
    r = new T.Box3(),
    mat = camera.matrixWorldInverse
  camera.updateMatrixWorld()
  const root = mode === 3 ? shell : house
  root.updateMatrixWorld(true)
  root.traverseVisible((o) => {
    if (!o.isMesh || layerOf(o) === 'Site') return
    const p = o.geometry.attributes.position
    for (let i = 0; i < p.count; i++) {
      vs.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)
      if (mode === 2 && plane.distanceToPoint(vs) < -0.08) continue
      if (ground.visible && vs.y < -0.33) continue
      r.expandByPoint(vs.applyMatrix4(mat))
    }
  })
  if (r.isEmpty()) return
  const sz = r.getSize(vec()),
    ctr = r.getCenter(vec()).applyMatrix4(camera.matrixWorld)
  const mini = width < 625
  const fill = snapshot || (tablet.matches && (mode === 0 || mode === 3))
  const maxWidth = width * (fill || mini ? 0.89 : tags ? 0.78 : 0.85)
  // Leave clearance for the bottom slider in Exploded and Section views.
  let heightFraction = mode === 0 ? (mini ? 0.71 : 0.78) : 0.72
  if (mode === 1 || mode === 2) heightFraction = mini ? 0.58 : mode === 1 ? 0.71 : 0.65
  if (fill && !mini) heightFraction = 0.82
  const maxHeight = height * heightFraction
  const scale = Math.min(maxWidth / sz.x, maxHeight / sz.y)
  const off = axisVector().multiplyScalar(distance)
  const yShift = mode === 1 || mode === 2 ? (mini ? 40 : 56) : 0
  ctr.addScaledVector(vec(0, 1, 0).applyQuaternion(camera.quaternion), -yShift / scale)
  camera.zoom = Math.max(0.01, Math.min(20, (100 * scale) / height))
  camera.updateProjectionMatrix()
  controls.target.copy(ctr)
  camera.position.copy(ctr).add(off)
  controls.update()
  invalidate()
}
function resize() {
  const rect = $('stage').getBoundingClientRect()
  width = snapshot ? 800 : Math.max(1, rect.width)
  height = snapshot ? 480 : Math.max(1, rect.height)
  camera.left = (-50 * width) / height
  camera.right = -camera.left
  camera.top = 50
  camera.bottom = -50
  camera.updateProjectionMatrix()
  if (canRender) fits()
}
function chooseCam(name) {
  $('cameraMenu').hidden = true
  $('camera').setAttribute('aria-expanded', 'false')
  document.body.classList.remove('open')
  if (!canRender) return
  preset = name
  $('angle').textContent = name
  const d = vec(...dirMap[name]).normalize()
  camera.position.copy(controls.target).addScaledVector(d, distance)
  controls.update()
  updateScene()
  fits()
}
function fillCameras() {
  $('cameraMenu').innerHTML = [
    ['3D', 'Front'],
    ['3D', 'Rear'],
    ['W', 'West'],
    ['E', 'East'],
    ['N', 'North'],
    ['S', 'South'],
    ['↑', 'Plan'],
    ['↓', 'Underside'],
  ]
    .map(([code, name]) => '<button><span>' + code + '</span>' + name + '</button>')
    .join('')
  ;[...$('cameraMenu').children].forEach((b) => (b.onclick = () => chooseCam(b.lastChild.textContent)))
}
// Cut every visible solid. Sweep the oriented intersection segments to fill cut faces.
// A nonzero winding rule keeps the opening holes and overlapping trim intact.
function cutBoundary(d, u) {
  const lines = []
  // Trace only boundary faces, ignoring sashes and outlines, exactly at the section.
  shell.updateMatrixWorld(true)
  const pp = [vec(), vec(), vec()]
  shell.traverse((o) => {
    if (!o.isMesh || o.material.name === 'Outline' || o.material.name === 'Frame') return
    const {
      index,
      attributes: { position: p },
    } = o.geometry
    for (let i = 0; i < (index ? index.count : p.count); i += 3) {
      for (let j = 0; j < 3; j++)
        pp[j].fromBufferAttribute(p, index ? index.getX(i + j) : i + j).applyMatrix4(o.matrixWorld)
      let a, b
      for (let j = 0; j < 3; j++) {
        const f = pp[j],
          g = pp[(j + 1) % 3]
        if (f[axis] < d === g[axis] < d) continue
        const pt = f.clone().lerp(g, (d - f[axis]) / (g[axis] - f[axis]))
        if (f[axis] < d) a = pt
        else b = pt
      }
      if (!a || !b || a.distanceTo(b) < 1e-6) continue
      const t = b.clone().sub(a).normalize().multiplyScalar(0.095)
      const r = vec()
      r[u] = -t.y
      r.y = t[u]
      a[axis] = b[axis] = d - 0.0002
      a.sub(t)
      b.add(t)
      const q = [a.clone().add(r), b.clone().add(r), b.clone().sub(r), a.clone().sub(r)]
      for (const k of [0, 1, 2, 0, 2, 3]) lines.push(...q[k].toArray())
    }
  })
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(lines, 3))
  heatTrace = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      color: 0xf06126,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  )
  heatTrace.renderOrder = 20
  scene.add(heatTrace)
}
function section() {
  for (const obj of [heatTrace, gradeFill])
    if (obj) {
      scene.remove(obj)
      obj.geometry.dispose()
      obj.material.dispose()
    }
  heatTrace = gradeFill = null
  if (cap) {
    scene.remove(cap)
    cap.geometry.dispose()
    cap.material.dispose()
    cap = null
  }
  if (mode !== 2) return
  const d = cut - (axis === 'z' ? bounds.cy : bounds.cx) + 0.00041,
    u = axis === 'z' ? 'x' : 'z'
  plane.normal.set(0, 0, 0)
  plane.normal[axis] = -1
  plane.constant = d
  if (shown.Garage && data.grade.length) {
    const b = data.garageBounds
    const xe = Math.min(b.X, axis === 'x' ? cut : b.X),
      ze = Math.min(b.Y, axis === 'z' ? cut : b.Y)
    const floor = Math.min(-0.63, ...data.sections.map((p) => p.h))
    if (xe > b.x && ze > b.y && floor < -0.64) {
      // Clip the solid itself to leave a closed cut face even on an L-shaped slab.
      const footprint = intersection(data.grade, [
        [
          [b.x, b.y],
          [xe, b.y],
          [xe, ze],
          [b.x, ze],
        ],
      ])
      const paths = footprint.map(([outside, ...holes]) => {
        const vectors = (ring) => ring.map(([x, y]) => new T.Vector2(x - bounds.cx, bounds.cy - y))
        const path = new T.Shape(vectors(outside))
        path.holes = holes.map((r) => new T.Path(vectors(r)))
        return path
      })
      const geo = new T.ExtrudeGeometry(paths, { depth: -floor - 0.63, bevelEnabled: false })
      geo.rotateX(-Math.PI / 2)
      geo.translate(0, floor, 0)
      const mat = new T.MeshStandardMaterial({ color: 0xb8ab93, roughness: 1 })
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying vec3 earth;\n' +
          shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\nearth=(modelMatrix*vec4(transformed,1.)).xyz;',
          )
        shader.fragmentShader =
          'varying vec3 earth;\n' +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\nfloat stripe=fract((earth.x-earth.z-earth.y)*1.2);diffuseColor.rgb *= .75+.25*smoothstep(.0,.13,stripe);',
          )
      }
      gradeFill = new T.Mesh(geo, mat)
      scene.add(gradeFill)
    }
  }
  if (traceEnabled && Object.values(shown).every(Boolean)) cutBoundary(d, u)
  // Each cut color is filled separately, then drawn a hair in front of the general cut face.
  const buckets = new Map()
  const vs = [vec(), vec(), vec()]
  const matrix = new T.Matrix4()
  house.updateMatrixWorld(true)
  house.traverseVisible((o) => {
    if (!o.isMesh) return
    // Skip whole parts that the plane misses.
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
    const box = o.geometry.boundingBox.clone().applyMatrix4(matrix.copy(o.matrixWorld))
    if (box.min[axis] >= d || box.max[axis] < d) return
    const color = cutColors[o.material.name] ?? 0x3f4a45
    if (!buckets.has(color)) buckets.set(color, { segments: [], edges: new Set() })
    const { segments, edges } = buckets.get(color)
    const {
      index,
      attributes: { position: p },
    } = o.geometry
    for (let i = 0; i < (index ? index.count : p.count); i += 3) {
      for (let j = 0; j < 3; j++)
        vs[j].fromBufferAttribute(p, index ? index.getX(i + j) : i + j).applyMatrix4(o.matrixWorld)
      let a, b
      for (let j = 0; j < 3; j++) {
        const q = vs[j],
          r = vs[(j + 1) % 3]
        if (q[axis] < d === r[axis] < d) continue
        const pt = q.clone().lerp(r, (d - q[axis]) / (r[axis] - q[axis]))
        if (q[axis] < d) a = pt
        else b = pt
      }
      if (!a || !b || Math.abs(a[u] - b[u]) < 1e-6) continue
      const k = (b.y - a.y) / (b[u] - a[u]),
        c = a.y - k * a[u]
      const lo = Math.min(a[u], b[u]),
        hi = Math.max(a[u], b[u])
      edges.add(lo)
      edges.add(hi)
      segments.push({ k, c, lo, hi, sgn: a[u] < b[u] ? 1 : -1 })
    }
  })
  const tr = [],
    tints = []
  for (const [color, { segments, edges }] of buckets) {
    const tint = new T.Color(color)
    const face = d - (color === 0x3f4a45 ? 0.001 : 0.0007)
    const xx = [...edges].sort((a, b) => a - b)
    segments.sort((a, b) => a.lo - b.lo)
    const point = (x, g) => (axis === 'z' ? [x, g.k * x + g.c, face] : [face, g.k * x + g.c, x])
    let active = [],
      next = 0
    for (let j = 1; j < xx.length; j++) {
      const l = xx[j - 1],
        r = xx[j],
        m = (l + r) / 2
      if (r - l < 1e-6) continue
      while (next < segments.length && segments[next].lo < m) active.push(segments[next++])
      active = active.filter((s) => s.hi > m)
      const list = active.slice().sort((a, b) => a.k * m + a.c - b.k * m - b.c)
      let start,
        sum = 0
      for (const v of list) {
        if (!sum) start = v
        sum += v.sgn
        if (!sum && start) {
          const a = point(l, start),
            b = point(r, start),
            c = point(r, v),
            e = point(l, v)
          tr.push(...a, ...b, ...c, ...a, ...c, ...e)
          for (let n = 0; n < 6; n++) tints.push(tint.r, tint.g, tint.b)
        }
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(tr, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(tints, 3))
  cap = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  scene.add(cap)
}
function updateScene() {
  if (!canRender) return
  house.visible = mode !== 3
  shell.visible = mode === 3
  const alt = mode === 1 && !isolated
  // Framing and insulation are inside closed assemblies, so the assembled view does not pay to draw them.
  for (const mesh of concealed) mesh.visible = mode !== 0 || Boolean(isolated) || !Object.values(shown).every(Boolean)
  for (let [id, , , , names] of layers) {
    for (let name of names) {
      const item = house.getObjectByName(name)
      if (!item) continue
      item.visible = shown[id]
      if (name.startsWith('Cover') && !shown['Story' + name.slice(5)] && !isolated) item.visible = false
      if (name === 'GarageRoof' && !shown.Garage && !isolated) item.visible = false
      item.position.y = alt ? (shift[name] || 0) * spacing * FT : 0
    }
  }
  const full =
    data.sections.some((s) => s.order === 0) &&
    mode === 0 &&
    Object.values(shown).every(Boolean) &&
    preset !== 'Underside'
  ground.visible = grid.visible = full && axisVector().y > 0.003
  site.visible = full && axisVector().y > 0.003
  renderer.clippingPlanes = mode === 2 ? [plane] : []
  section()
  renderer.shadowMap.needsUpdate = true
  invalidate()
}
function isolate(id) {
  isolated = id
  shown = { ...start }
  if (id) {
    for (const k in shown) shown[k] = id === k
  }
  panel()
  configure()
  document.body.classList.remove('open')
  if (mode !== 2) chooseCam(id && id !== 'roof' ? 'Above' : 'Front')
  else {
    updateScene()
    fits()
  }
}
function toggle(id) {
  isolated = ''
  shown[id] = !shown[id]
  if (!Object.values(shown).some(Boolean)) shown = { ...start }
  panel()
  configure()
  updateScene()
  if (preset === 'Plan' && shown.roof) chooseCam('Front')
  else fits()
}
function configure() {
  const box = $('variables')
  box.hidden = !(mode === 2 || (mode === 1 && !isolated))
  $('stage').classList.toggle('withControls', !box.hidden)
  box.innerHTML = ''
  if (mode === 1 && !isolated) {
    box.innerHTML =
      '<div class="control"><label for="space">Layer spacing</label><output id="spaceVal"></output></div><input type="range" id="space" min="0" max="155" step="1">'
    const val = $('space')
    val.value = spacing * 100
    $('spaceVal').textContent = val.value + '%'
    val.oninput = () => {
      spacing = +val.value / 100
      $('spaceVal').textContent = val.value + '%'
      updateScene()
      fits()
    }
  }
  if (mode === 2) {
    box.innerHTML =
      '<div class="control"><div class="cutTypes"><button id="cross">Front cut</button> <button id="side">Side cut</button></div><output id="sliceVal"></output></div><input aria-label="Section location" type="range" id="slice" step="0.1">'
    if (data.hasEnvelope && Object.values(shown).every(Boolean)) {
      box.insertAdjacentHTML('beforeend', '<button id="trace"><span></span>Thermal boundary</button>')
      state($('trace'), traceEnabled)
      $('trace').onclick = () => {
        traceEnabled = !traceEnabled
        state($('trace'), traceEnabled)
        section()
        invalidate()
      }
    }
    const change = (dir) => {
      axis = dir
      cut = dir === 'x' ? sideCut() : frontCut()
      configure()
      chooseCam(axis === 'z' ? 'Section' : 'Side')
    }
    $('cross').onclick = () => change('z')
    $('side').onclick = () => change('x')
    $(axis === 'z' ? 'cross' : 'side').classList.add('active')
    const slider = $('slice')
    const origin = axis === 'z' ? bounds.y : bounds.x
    slider.min = origin + 0.05
    slider.max = (axis === 'z' ? bounds.Y : bounds.X) - 0.05
    slider.step = 0.05
    slider.value = cut
    const report = () => {
      $('sliceVal').textContent = (cut - origin).toFixed(1) + ' ft from ' + (axis === 'z' ? 'rear' : 'left')
    }
    slider.oninput = () => {
      cut = +slider.value
      report()
      section()
      renderer.shadowMap.needsUpdate = true
      invalidate()
    }
    report()
  }
}
function setMode(next) {
  mode = next
  isolated = ''
  shown = { ...start }
  cut = frontCut()
  axis = 'z'
  spacing = 1
  panel()
  configure()
  chooseCam(mode === 2 ? 'Section' : 'Front')
}
function statusText(str) {
  $('loading').textContent = str
}
function startButtons() {
  fillCameras()
  all('[data-mode]').forEach((b) => (b.onclick = () => setMode(+b.dataset.mode)))
  $('all').onclick = () => isolate('')
  $('levels').onclick = () => document.body.classList.toggle('open')
  $('closeLayers').onclick = () => document.body.classList.remove('open')
  $('camera').onclick = () => {
    const menu = $('cameraMenu')
    menu.hidden = !menu.hidden
    $('camera').setAttribute('aria-expanded', !menu.hidden)
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.topbar')) {
      $('cameraMenu').hidden = true
      $('camera').setAttribute('aria-expanded', 'false')
    }
    if (!e.target.closest('aside,#levels,dialog')) document.body.classList.remove('open')
  })
  $('tags').onclick = () => {
    tags = !tags
    state($('tags'), tags)
    invalidate()
  }
  $('fit').onclick = () => fits()
  $('home').onclick = () => setMode(0)
  $('compass').onclick = () => chooseCam('Front')
  const zoom = (f) => {
    camera.zoom = T.MathUtils.clamp(camera.zoom * f, 0.01, 20)
    camera.updateProjectionMatrix()
    invalidate()
  }
  $('zin').onclick = () => zoom(1.23)
  $('zout').onclick = () => zoom(1 / 1.23)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.body.classList.remove('open')
      $('cameraMenu').hidden = true
    }
    if (e.target !== $('world')) return
    if (e.key === '+' || e.key === '=') zoom(1.15)
    if (e.key === '-') zoom(1 / 1.15)
    if (e.key.startsWith('Arrow')) {
      const v = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
      v.theta += e.key === 'ArrowRight' ? 0.16 : e.key === 'ArrowLeft' ? -0.16 : 0
      v.phi += e.key === 'ArrowUp' ? -0.13 : e.key === 'ArrowDown' ? 0.13 : 0
      v.makeSafe()
      camera.position.setFromSpherical(v).add(controls.target)
      controls.update()
      e.preventDefault()
    }
  })
}
// Locate each section label on a real interval of the current cut.
function cutPins() {
  const k = axis === 'x' ? 0 : 1,
    v = axisVector()
  if ((axis === 'x' ? v.x : v.z) < 0) return []
  const longest = new Map()
  for (const part of data.sections) {
    for (const poly of part.shape) {
      const xs = []
      for (const ring of poly)
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length]
          if (a[k] > cut !== b[k] > cut)
            xs.push(a[1 - k] + ((b[1 - k] - a[1 - k]) * (cut - a[k])) / (b[k] - a[k]))
        })
      xs.sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i += 2) {
        const m = (xs[i] + xs[i - 1]) / 2,
          size = xs[i] - xs[i - 1]
        if (size < 0.1 || size <= (longest.get(part.layer)?.size || 0)) continue
        const x = k ? m : cut,
          y = k ? cut : m
        const top = part.top[0] + x * part.top[1] + y * part.top[2]
        const low = part.ceiling ? part.ceiling[0] + x * part.ceiling[1] + y * part.ceiling[2] : part.h
        const layer = data.layers.find((l) => l.id === part.layer)
        const detail = part.followsCeiling
          ? 'Follows ceiling'
          : part.ceiling
            ? Math.round((top - low) * 10) / 10 + ' ft above ceiling'
          : part.role === 'open'
            ? 'Open to below'
            : part.role === 'garage'
              ? layer.size + ' ft²'
              : Math.round((top - part.h) * 10) / 10 + ' ft to top'
        longest.set(part.layer, {
          size,
          layer: part.layer,
          title: layer.name,
          detail,
          position: [x, y, part.followsCeiling ? top - 0.12 : (low + top) / 2],
        })
      }
    }
  }
  return [...longest.values()]
}
function tagsForView() {
  const v = axisVector()
  let type =
    mode === 3
      ? v.y < 0
        ? 'underside'
        : 'top'
      : isolated
        ? 'layer'
        : mode === 1
          ? 'exploded'
          : v.y < 0
            ? 'below'
            : Math.abs(v.z) < 0.33 && v.y < 0.85
              ? v.x > 0
                ? 'right'
                : 'left'
              : v.z < 0
                ? 'rear'
                : 'front'
  let pins = mode === 2 ? cutPins() : data.pins.filter((p) => p.mode === type)
  if (mode === 0 && !isolated && !pins.length)
    pins = data.pins.filter((p) => p.mode === 'layer' && p.layer.startsWith('Story'))
  if (isolated && mode !== 2) pins = pins.filter((p) => p.layer === isolated)
  if (type === 'underside')
    pins.sort((a, b) => Number(a.title === 'Exposed floor') - Number(b.title === 'Exposed floor'))
  if (mode === 1 && !isolated && shown.roof) {
    const item = house.getObjectByName(layers.find((l) => l[0] === 'roof')[4][0])
    const pos = new T.Box3().setFromObject(item).getCenter(vec())
    pins = [
      ...pins,
      {
        layer: 'roof',
        title: 'Roof',
        detail: 'Illustrative profile',
        position: [pos.x + bounds.cx, pos.z + bounds.cy, pos.y - (shift[item.name] || 0) * spacing],
      },
    ]
  }
  return pins.map((pin) => {
    const p = world(...pin.position)
    const layer = layers.find((l) => l[4].includes(pin.layer))?.[0] ?? pin.layer
    const side = p.x > 0 ? 1 : -1
    const above = pin.position[2] > 8
    return {
      p,
      layer,
      title: safe(pin.title),
      detail: safe(pin.detail),
      side,
      offset: (above ? -1 : 1) * (mode === 0 ? 58 : 24),
    }
  })
}
function underView() {
  return axisVector().y < -0.03
}
function labels() {
  const root = $('callouts')
  root.replaceChildren()
  if (!tags || height < 345) return
  const small = width < 699,
    pad = small ? 10 : 23
  const low = height - (mode === 1 || mode === 2 ? 146 : 58)
  if (small && height < 415) return
  const occupied = [],
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  let marks = ''
  root.append(svg)
  for (let { p, layer, title, detail, side, offset } of tagsForView()) {
    if (layer && !shown[layer] && mode !== 3) continue
    if (mode === 1 && !isolated) {
      const key = layers.find((l) => l[0] === layer)?.[4][0]
      p.y += (shift[key] || 0) * spacing
    }
    p.project(camera)
    const x = ((p.x + 1) * width) / 2,
      y = ((1 - p.y) * height) / 2
    if (x < pad || x > width - pad || y < 45 || y > height - 15) continue
    if (Math.abs(x - width / 2) > width * 0.12) side = x < width / 2 ? -1 : 1
    if (mode === 1 && !isolated && !small && layer !== 'roof')
      side = layers.findIndex((l) => l[0] === layer) % 2 ? 1 : -1
    const b = document.createElement('div')
    b.className = 'pin'
    b.innerHTML = '<b>' + title + '</b><span>' + detail + '</span>'
    root.append(b)
    const w = b.offsetWidth,
      h = b.offsetHeight
    let l = side < 0 ? pad : width - pad - w
    let top = T.MathUtils.clamp(y + offset - h / 2, side > 0 ? 112 : 78, low - h)
    if (small) {
      const upper =
        mode === 0 && !isolated && !underView() && axisVector().z > 0 ? offset < 0 : y < height * 0.49
      if (mode === 0 && !isolated && title === 'Entry door') side = 1

      top = upper ? (side > 0 ? 99 : 84) : low - h - (side > 0 ? 28 : 7)
      l = side > 0 ? width - pad - w : pad
    }
    if (
      !small &&
      (Math.abs(x - (side < 0 ? l + w : l)) < 25 || (side > 0 && x > l) || (side < 0 && x < l + w))
    ) {
      top = offset < 0 ? Math.min(y - h - 32, top) : Math.max(y + 29, top)
    }
    if (!small && mode === 1) {
      const candidates = [0, 1, -1, 2, -2].map((i) => top + i * (h + 12))
      top =
        candidates.find(
          (t) =>
            t >= (side > 0 ? 104 : 60) &&
            t + h <= low &&
            !occupied.some(
              (r) => r.l < l + w + 5 && l < r.l + r.w + 5 && r.t < t + h + 8 && r.t + r.h + 8 > t,
            ),
        ) ?? top
    }
    if (side > 0 && top + h > height - 204) l -= small ? 55 : 53
    if (
      top < 59 ||
      top + h > low + 1 ||
      (top + h > height - 130 && side > 0 && width < 500 && x > width - 86) ||
      occupied.some((r) => l < r.l + r.w + 5 && l + w + 5 > r.l && r.t < top + h + 8 && r.t + r.h + 8 > top)
    ) {
      b.remove()
      continue
    }
    const tx = T.MathUtils.clamp(x, l, l + w),
      ty = T.MathUtils.clamp(y, top + 9, top + h - 9)
    if (Math.hypot(tx - x, ty - y) < 18) {
      b.remove()
      continue
    }
    occupied.push({ l, w, t: top, h })
    b.style.transform = 'translate(' + Math.round(l) + 'px,' + Math.round(top) + 'px)'
    const toX = side < 0 ? l + w : l
    const endY = top + h / 2
    const endX = side > 0 ? toX - 18 : toX + 18
    const line =
      small || Math.abs(toX - x) < 32
        ? 'M' + x + ' ' + y + ' L' + (l + w / 2) + ' ' + endY
        : 'M' + x + ' ' + y + ' L' + endX + ' ' + endY + ' H' + toX
    marks +=
      '<path d="' +
      line +
      '" opacity=".81"/><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="4.4" fill="#024c3e" stroke="#fff" stroke-width="1.7"/>'
  }
  svg.innerHTML = marks
}
function makeGrid() {
  // Faint 5 ft drafting grid. Fade it before it reaches the edge of the stage.
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader:
      'varying vec3 loc; void main(){vec4 p = modelMatrix*vec4(position,1.);loc=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:
      'varying vec3 loc; void main(){vec2 c=loc.xz/5.;vec2 u=abs(fract(c-.5)-.5)/fwidth(c);float l=1.-min(min(u.x,u.y),1.);float f=1.-smoothstep(25.,49.,length(loc.xz));gl_FragColor=vec4(.23,.31,.28,l*f*.095);}',
  })
  const g = new T.Mesh(new T.PlaneGeometry(160, 160), mat)
  g.rotation.x = -Math.PI / 2
  g.position.y = -0.306
  return g
}
// The audit page behind a modeled part, when the relationship is clear.
function auditLink(name, component, group) {
  const match = data.assemblies.find((a) => a.names.includes(component))
  if (match) return match.link
  if (/^(Window|Door|Double door|Sliding door|Cellar door|Skylight)/.test(name)) return { subsection: 'openings' }
  if (/^(Attic stairs|Attic hatch|Knee wall hatch|Ceiling-following attic|Attic floor)/i.test(name)) return { subsection: 'attics' }
  if (/^Foundation wall/.test(name)) return { subsection: 'foundations' }
  if (/^(Exterior walls|Interior finish)/.test(name)) return data.assemblies.find((a) => a.place === 'wall')?.link ?? { subsection: 'walls' }
  if (/^Sloped (ceiling|roof)/.test(name) && group.startsWith('Cover')) return { subsection: 'attics' }
  return null
}
function setUpPicking() {
  let a = null
  const canvas = $('world')
  canvas.addEventListener('pointerdown', (e) => (a = [e.clientX, e.clientY]))
  canvas.addEventListener('pointerup', (e) => {
    if (!a || Math.hypot(e.clientX - a[0], e.clientY - a[1]) > 4 || e.button !== 0) return
    const rc = canvas.getBoundingClientRect()
    const ray = new T.Raycaster()
    ray.setFromCamera(
      { x: (2 * (e.clientX - rc.left)) / width - 1, y: 1 - (2 * (e.clientY - rc.top)) / height },
      camera,
    )
    const root = mode === 3 ? shell : house
    const meshes = []
    root.traverseVisible((o) => {
      if (o.isMesh) meshes.push(o)
    })
    const hit = ray
      .intersectObjects(meshes, false)
      .find((h) => mode !== 2 || plane.distanceToPoint(h.point) >= 0)
    if (!hit) {
      $('selection').hidden = true
      return
    }
    const l = layerOf(hit.object)
    let o = hit.object
    while (!o.userData.component && o.parent && o.parent !== root) o = o.parent
    const id = layers.find((row) => row[4].includes(l))?.[0]
    if (!id) return
    let name = (o.userData.component || l).replace(/ • [0-9a-f]{4}$/, '').replace(/(\d)x(\d)/g, '$1 × $2')

    const sect = $('selection')
    sect.innerHTML =
      '<button aria-label="Close detail">' +
      I('x') +
      '</button><b>' +
      layers.find((row) => row[0] === id)[1] +
      '</b><p>' +
      safe(name) +
      '</p>' +
      linkButton(auditLink(name, o.userData.component || '', l), 'Open in Envelope')
    bindLinks(sect)
    sect.hidden = false
    sect.querySelector('button').onclick = () => (sect.hidden = true)
    if (width <= 840) document.body.classList.add('open')
    sect.scrollIntoView({ block: 'nearest' })
  })
}
function finishSnapshot(image) {
  controls?.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss()
  parent.postMessage({ type: 'home-layout-snapshot', image }, '*')
}
async function startViewer() {
  startButtons()
  panel()
  const cvs = $('world')
  if (!cvs.getContext('webgl2', { antialias: true, alpha: true })) {
    if (snapshot) return finishSnapshot(null)
    $('fallback').hidden = false
    $('still').src = ASSETS.plans[data.active]
    $('loading').hidden = true
    for (const el of all('#nav,#tags,#compass,#scale,.hint,.switch,.ashead,#layerList,#tip')) el.hidden = true
    return
  }
  renderer = new T.WebGLRenderer({
    canvas: cvs,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, distance * 4)
  camera.position.set(50, 43, 82)
  controls = new OrbitControls(camera, cvs)
  controls.minPolarAngle = 0.0001
  controls.maxPolarAngle = Math.PI - 0.01
  controls.minZoom = 0.01
  controls.maxZoom = 20
  controls.zoomSpeed = 1.1
  controls.rotateSpeed = 0.72
  controls.screenSpacePanning = true
  controls.addEventListener('start', () => {
    changing = true
  })
  controls.addEventListener('end', () => {
    changing = false
    invalidate()
  })
  controls.addEventListener('change', () => {
    if (!canRender) return
    if (changing && Math.abs(axisVector().dot(vec(...dirMap[preset]).normalize())) < 0.999)
      $('angle').textContent = 'Orbit'
    const on =
      data.sections.some((s) => s.order === 0) &&
      mode === 0 &&
      Object.values(shown).every(Boolean) &&
      axisVector().y > 0.01
    if (on !== ground.visible) {
      ground.visible = grid.visible = site.visible = on
      renderer.shadowMap.needsUpdate = true
    }
    invalidate()
  })
  resize()
  scene.add(new T.HemisphereLight(0xffffff, 0xe6dfd8, 1.78))
  sun = new T.DirectionalLight(0xfff1dc, 2.15)
  sun.position.set(-39, 85, 57)
  sun.target.position.set(0, 15, 0)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -58, right: 58, bottom: -54, top: 54, near: 1, far: 215 })
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.044
  scene.add(sun, sun.target)
  const fill = new T.DirectionalLight(0xe3edff, 0.69)
  fill.position.set(19, 23, -39)
  scene.add(fill)
  const edge = new T.DirectionalLight(0xfffafe, 0.3)
  edge.position.set(23, 14, 18)
  scene.add(edge)
  ground = new T.Mesh(
    new T.PlaneGeometry(400, 400),
    new T.ShadowMaterial({ color: 0x536153, opacity: 0.185, depthWrite: false }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.314
  ground.receiveShadow = true
  // Grade occludes below-ground construction only in the assembled view.
  const soil = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshBasicMaterial({ colorWrite: false }))
  soil.position.z = -0.002
  soil.renderOrder = -20
  ground.add(soil)
  grid = makeGrid()
  scene.add(ground, grid)
  ;[house, shell] = await Promise.all([load(gb), data.hasEnvelope ? load(hb) : new T.Group()])
  house.scale.setScalar(1 / FT)
  shell.scale.setScalar(1 / FT)
  site = house.getObjectByName('Site') || new T.Group()
  if (!data.hasEnvelope) {
    const btn = document.querySelector('[data-mode="3"]')
    btn.disabled = true
    btn.title = 'No conditioned areas are mapped'
  }
  scene.add(house, shell)
  const converted = new Map()
  for (const obj of [house, shell])
    obj.traverse((o) => {
      if (!o.isMesh) return
      const m = o.material
      o.castShadow = m.name !== 'Screen'
      o.receiveShadow = true
      if (!converted.has(m)) converted.set(m, modelMaterial(m, obj === shell))
      o.material = converted.get(m)
      if (obj === house && isFraming(m.name)) concealed.push(o)
    })
  await document.fonts.ready
  canRender = true
  $('loading').hidden = true
  setMode(0)
  if (snapshot) {
    // Capture only the default exterior canvas, without viewer controls or callouts.
    renderScene()
    cvs.toBlob(finishSnapshot, 'image/png')
    return
  }
  setUpPicking()
  new ResizeObserver(resize).observe($('stage'))
  tablet.addEventListener('change', resize)
}
startViewer().catch((e) => {
  if (snapshot) return finishSnapshot(null)
  console.error(e)
  statusText('Unable to load the model. Open the GLB from Downloads.')
})
