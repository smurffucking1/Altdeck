import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SIZE = 512
const SS = 2 // supersampling factor
const W = SIZE * SS

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
function encodePng(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const mix = (a, b, t) => a + (b - a) * t

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r)
  const qy = Math.abs(py - cy) - (hh - r)
  const ax = Math.max(qx, 0)
  const ay = Math.max(qy, 0)
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r
}
function segmentDistance(px, py, ax, ay, bx, by) {
  const abx = bx - ax
  const aby = by - ay
  const t = clamp01(((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby || 1))
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t))
}
const coverage = (sdf) => clamp01(0.5 - sdf)

function over(dst, src, alpha) {
  const a = clamp01(alpha)
  return [src[0] * a + dst[0] * (1 - a), src[1] * a + dst[1] * (1 - a), src[2] * a + dst[2] * (1 - a), clamp01(a + dst[3] * (1 - a))]
}

const rgba = Buffer.alloc(W * W * 4)
const half = W / 2
const scale = W / 512

for (let y = 0; y < W; y++) {
  for (let x = 0; x < W; x++) {
    const px = x / scale
    const py = y / scale
    let out = [0, 0, 0, 0]

    const bgSdf = roundedRect(px, py, 256, 256, 244, 244, 116)
    const bgA = coverage(bgSdf)
    if (bgA > 0) {
      const t = clamp01((px * 0.35 + py * 0.75) / 512)
      const r = mix(139, 82, t)
      const g = mix(112, 52, t)
      const b = mix(255, 232, t)
      out = over(out, [r, g, b], bgA)
    }

    const backSdf = roundedRect(px, py, 214, 268, 118, 150, 44)
    out = over(out, [255, 255, 255], coverage(backSdf) * 0.26)

    const cardSdf = roundedRect(px, py, 286, 236, 132, 158, 46)
    out = over(out, [255, 255, 255], coverage(cardSdf) * 0.97)

    const line = (ax, ay, bx, by) => coverage(segmentDistance(px, py, ax, ay, bx, by) - 11)
    const ink = [26, 23, 48]
    out = over(out, ink, line(214, 188, 372, 188) * 0.92)
    out = over(out, ink, line(214, 236, 372, 236) * 0.92)
    out = over(out, ink, line(214, 284, 320, 284) * 0.92)

    const i = (y * W + x) * 4
    rgba[i] = out[0]
    rgba[i + 1] = out[1]
    rgba[i + 2] = out[2]
    rgba[i + 3] = out[3] * 255
  }
}

// Downsample
const out = Buffer.alloc(SIZE * SIZE * 4)
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + (x * SS + dx)) * 4
        r += rgba[i]
        g += rgba[i + 1]
        b += rgba[i + 2]
        a += rgba[i + 3]
      }
    }
    const n = SS * SS
    const i = (y * SIZE + x) * 4
    out[i] = r / n
    out[i + 1] = g / n
    out[i + 2] = b / n
    out[i + 3] = a / n
  }
}

mkdirSync('build', { recursive: true })
const file = join('build', 'icon.png')
writeFileSync(file, encodePng(SIZE, SIZE, out))
console.log(`wrote ${file}`)
