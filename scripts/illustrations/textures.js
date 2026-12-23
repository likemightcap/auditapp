import * as T from 'three'

export function random(seed) {
  let value = seed * 7919 + 13
  return () => {
    value = (value * 48271) % 2147483647
    return value / 2147483647
  }
}
const canvas = (w, h = w) => {
  const element = document.createElement('canvas')
  element.width = w; element.height = h
  return [element, element.getContext('2d')]
}
const clamp = v => Math.max(0, Math.min(255, v))

// Smooth value noise, layered into the relief that real fibre and foam surfaces show.
function relief(w, h, cells, seed, octaves = 4) {
  const next = random(seed), out = new Float32Array(w * h)
  let amplitude = 1, total = 0
  for (let octave = 0; octave < octaves; octave++, cells *= 2, amplitude *= 0.55) {
    const cols = cells + 1, rows = Math.max(2, Math.round(cells * h / w)) + 1
    const grid = Float32Array.from({ length: cols * rows }, next)
    for (let r = 0; r < rows; r++) grid[r * cols + cols - 1] = grid[r * cols]
    for (let c = 0; c < cols; c++) grid[(rows - 1) * cols + c] = grid[c]
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w * (cols - 1), v = y / h * (rows - 1), i = Math.floor(u), j = Math.floor(v)
      const s = (u - i) ** 2 * (3 - 2 * (u - i)), t = (v - j) ** 2 * (3 - 2 * (v - j))
      const a = grid[j * cols + i], b = grid[j * cols + i + 1], c = grid[(j + 1) * cols + i], d = grid[(j + 1) * cols + i + 1]
      out[y * w + x] += amplitude * ((a + (b - a) * s) * (1 - t) + (c + (d - c) * s) * t)
    }
    total += amplitude
  }
  return out.map(v => v / total)
}
function shade(w, h, field, low, high, strength, grain = 8, seed = 5) {
  const [element, context] = canvas(w, h), image = context.createImageData(w, h), next = random(seed)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, value = field[i]
    const slope = (field[y * w + (x + 1) % w] - field[y * w + (x + w - 1) % w]) - (field[((y + 1) % h) * w + x] - field[((y + h - 1) % h) * w + x])
    const light = slope * strength, dust = (next() - 0.5) * grain
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = clamp(low[c] + (high[c] - low[c]) * value * 1.15 + light + dust)
    image.data[i * 4 + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return [element, context]
}
function fibres(context, w, h, count, colors, seed, length = 26, width = 0.7, alpha = 0.35) {
  const next = random(seed)
  context.lineCap = 'round'
  for (let i = 0; i < count; i++) {
    const x = next() * w, y = next() * h, angle = next() * Math.PI * 2, size = length * (0.4 + next())
    context.strokeStyle = colors[Math.floor(next() * colors.length)]
    context.globalAlpha = alpha * (0.4 + next() * 0.6)
    context.lineWidth = width * (0.5 + next())
    context.beginPath()
    context.moveTo(x, y)
    context.quadraticCurveTo(x + Math.cos(angle) * size * 0.5 + (next() - 0.5) * size, y + Math.sin(angle) * size * 0.5 + (next() - 0.5) * size,
      x + Math.cos(angle) * size, y + Math.sin(angle) * size)
    context.stroke()
  }
  context.globalAlpha = 1
}

const surfaces = {
  batt: (w = 512, h = 512) => {
    const [element, context] = shade(w, h, relief(w, h, 7, 3, 5), [203, 108, 122], [250, 184, 190], 330, 14)
    fibres(context, w, h, w * h / 90, ['#ffdfe2', '#c86f80', '#f7a9b4', '#fff0f0'], 7, 24, 0.7, 0.5)
    return element
  },
  blown: (w = 512, h = 512) => {
    const [element, context] = shade(w, h, relief(w, h, 16, 21, 5), [196, 193, 189], [255, 255, 254], 460, 12)
    fibres(context, w, h, w * h / 260, ['#ffffff', '#d9d6d2', '#f5f3f0'], 9, 13, 0.9, 0.5)
    return element
  },
  cellulose: (w = 512, h = 512) => {
    const [element, context] = shade(w, h, relief(w, h, 26, 33, 4), [88, 86, 84], [186, 182, 176], 420, 26)
    const next = random(12)
    for (let i = 0; i < w * h / 60; i++) {
      context.save()
      context.translate(next() * w, next() * h)
      context.rotate(next() * 7)
      context.globalAlpha = 0.35 + next() * 0.5
      context.fillStyle = ['#8b8782', '#b9b4ad', '#6d6a67', '#cfcac2', '#9d9890', '#7c8288'][Math.floor(next() * 6)]
      context.fillRect(0, 0, 2 + next() * 7, 1.5 + next() * 4)
      context.restore()
    }
    return element
  },
  spray: (w = 512, h = 512) => {
    const field = relief(w, h, 9, 41, 3).map(v => Math.abs(Math.sin(v * 9)) * 0.55 + v * 0.45)
    return shade(w, h, field, [205, 171, 104], [251, 232, 183], 250, 7)[0]
  },
  rigid: (w = 512, h = 512) => {
    const [element, context] = shade(w, h, relief(w, h, 40, 51, 2), [92, 152, 190], [140, 192, 220], 60, 7)
    const next = random(4)
    for (let i = 0; i < w * h / 220; i++) {
      context.fillStyle = next() > 0.5 ? '#ffffff22' : '#1d567822'
      context.beginPath(); context.arc(next() * w, next() * h, 1 + next() * 2, 0, 7); context.fill()
    }
    context.fillStyle = '#2f6f9a55'
    context.fillRect(0, h * 0.62, w, Math.max(1.5, h * 0.012))
    context.fillStyle = '#ffffff55'
    context.fillRect(0, h * 0.632, w, Math.max(1, h * 0.008))
    return element
  },
  mineral: (w = 512, h = 512) => {
    const [element, context] = shade(w, h, relief(w, h, 11, 61, 5), [104, 92, 72], [186, 170, 138], 330, 20)
    fibres(context, w, h, w * h / 80, ['#d8c9a6', '#6d6048', '#a4936e', '#54503f'], 19, 20, 0.8, 0.5)
    return element
  },
  wood: (w = 512, h = 128) => {
    const [element, context] = canvas(w, h), next = random(71)
    context.fillStyle = '#dcb27a'; context.fillRect(0, 0, w, h)
    for (let i = 0; i < 70; i++) {
      const y = next() * h, drift = (next() - 0.5) * 12
      context.strokeStyle = next() > 0.45 ? '#b98a4e' : '#efd0a0'
      context.globalAlpha = 0.12 + next() * 0.3
      context.lineWidth = 0.6 + next() * 2.2
      context.beginPath(); context.moveTo(0, y)
      context.bezierCurveTo(w * 0.3, y + drift, w * 0.7, y - drift, w, y)
      context.stroke()
    }
    for (let i = 0; i < 3; i++) {
      const x = next() * w, y = h * (0.25 + next() * 0.5)
      context.globalAlpha = 0.5; context.fillStyle = '#8c5a2c'
      context.beginPath(); context.ellipse(x, y, 7, 4, 0, 0, 7); context.fill()
    }
    context.globalAlpha = 1
    return element
  },
  osb: (w = 512, h = 512) => {
    const [element, context] = canvas(w, h), next = random(81)
    context.fillStyle = '#cfa269'; context.fillRect(0, 0, w, h)
    for (let i = 0; i < 2600; i++) {
      context.save(); context.translate(next() * w, next() * h); context.rotate(next() * 7)
      context.globalAlpha = 0.5
      context.fillStyle = ['#dfba84', '#b98c55', '#e8c998', '#a97a45', '#d0a56c'][Math.floor(next() * 5)]
      context.fillRect(0, 0, 12 + next() * 34, 4 + next() * 9); context.restore()
    }
    return element
  },
  shingle: (w = 512, h = 512) => {
    const [element, context] = canvas(w, h), next = random(91)
    context.fillStyle = '#3f4448'; context.fillRect(0, 0, w, h)
    const rows = 12, row = h / rows
    for (let r = 0; r < rows; r++) for (let x = -(r % 3) * 21; x < w; x += 42) {
      const tone = 56 + next() * 34
      context.fillStyle = `rgb(${tone},${tone + 3},${tone + 5})`
      context.fillRect(x, r * row, 40, row - 3)
      context.fillStyle = '#0003'; context.fillRect(x, r * row + row - 5, 40, 3)
    }
    for (let i = 0; i < 9000; i++) { context.fillStyle = next() > 0.5 ? '#ffffff12' : '#00000022'; context.fillRect(next() * w, next() * h, 2, 2) }
    return element
  },
  siding: (w = 256, h = 512) => {
    const [element, context] = canvas(w, h)
    for (let i = 0; i < 12; i++) {
      const y = i * h / 12, g = context.createLinearGradient(0, y, 0, y + h / 12)
      g.addColorStop(0, '#ece0cd'); g.addColorStop(0.86, '#dccbb2'); g.addColorStop(0.9, '#a8957a'); g.addColorStop(1, '#e3d4bd')
      context.fillStyle = g; context.fillRect(0, y, w, h / 12)
    }
    return element
  },
  concrete: (w = 512, h = 512) => shade(w, h, relief(w, h, 6, 101, 6), [150, 147, 142], [205, 202, 196], 90, 14)[0],
  drywall: (w = 256, h = 256) => shade(w, h, relief(w, h, 30, 111, 2), [226, 219, 209], [240, 234, 226], 16, 4)[0],
  metal: (w = 256, h = 256) => shade(w, h, relief(w, h, 3, 121, 3), [182, 188, 192], [222, 226, 228], 12, 5)[0],
  soil: (w = 512, h = 512) => shade(w, h, relief(w, h, 24, 131, 4), [92, 70, 50], [158, 128, 96], 260, 22)[0],
  gravel: (w = 512, h = 512) => shade(w, h, relief(w, h, 44, 141, 3), [112, 108, 102], [200, 195, 188], 420, 26)[0],
  floorboard: (w = 512, h = 512) => {
    const [element, context] = canvas(w, h), plank = surfaces.wood(512, 64), next = random(151)
    for (let i = 0; i < 8; i++) {
      context.drawImage(plank, -next() * 200, i * 64, 720, 64)
      context.fillStyle = `rgba(120,70,30,${next() * 0.18})`; context.fillRect(0, i * 64, w, 64)
      context.fillStyle = '#6b421fa0'; context.fillRect(0, i * 64 + 62, w, 2)
    }
    return element
  },
}
export const textures = Object.fromEntries(Object.entries(surfaces).map(([name, make]) => [name, () => new T.CanvasTexture(make())]))

const swatch = name => () => {
  const [element, context] = canvas(320, 132)
  context.drawImage(surfaces[name](640, 264), 0, 0, 320, 132)
  const light = context.createLinearGradient(0, 0, 0, 132)
  light.addColorStop(0, '#ffffff30'); light.addColorStop(1, '#00000018')
  context.fillStyle = light; context.fillRect(0, 0, 320, 132)
  return element
}
export const swatches = { fiberglass_batt: swatch('batt'), blown_fiberglass: swatch('blown'), cellulose: swatch('cellulose'),
  spray_foam: swatch('spray'), rigid_foam: swatch('rigid'), mineral_wool: swatch('mineral') }
