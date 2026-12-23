// Labels are often shiny, faded or half in shadow. Dividing each pixel by the brightness around it removes
// uneven light and glare gradients, then a contrast stretch separates ink from metal.
export function flattenLight(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const gray = new Float32Array(width * height)
  for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2]
  const stride = width + 1
  const sums = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) for (let x = 0, row = 0; x < width; x++) {
    row += gray[y * width + x]
    sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
  }
  const radius = Math.max(12, Math.round(Math.min(width, height) / 18))
  const level = new Float32Array(gray.length)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1)
      const mean = (sums[bottom * stride + right] - sums[top * stride + right] - sums[bottom * stride + left] + sums[top * stride + left]) /
        ((bottom - top) * (right - left))
      level[y * width + x] = gray[y * width + x] / Math.max(12, mean)
    }
  }
  const histogram = new Uint32Array(256)
  for (const value of level) histogram[Math.min(255, Math.max(0, Math.round(value * 128)))]++
  const at = (share: number) => {
    let count = 0
    for (let bin = 0; bin < 256; bin++) if ((count += histogram[bin]) >= level.length * share) return bin / 128
    return 2
  }
  const low = at(0.02), high = Math.max(low + 0.08, at(0.9))
  const result = new Uint8ClampedArray(rgba.length)
  for (let i = 0; i < level.length; i++) {
    const value = ((level[i] - low) / (high - low)) * 255
    result[i * 4] = result[i * 4 + 1] = result[i * 4 + 2] = value
    result[i * 4 + 3] = 255
  }
  return result
}
