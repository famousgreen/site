import type { IncomingMessage } from 'node:http'
import { inflateSync } from 'node:zlib'
import { fail, header, readBody } from './shop-security.js'
import type { OrderPhotoReview } from './shop-store.js'

type PhotoImage = NonNullable<OrderPhotoReview['image']>
type PhotoType = PhotoImage['type']
export const maxPhotoBytes = 2 * 1024 * 1024
const maxSide = 4096
const maxPixels = 4 * 1024 * 1024
const validSize = (width: number, height: number) =>
  width > 0 && height > 0 && width <= maxSide && height <= maxSide && width * height <= maxPixels
const invalid = (): never => fail(400, 'Invalid or unsupported order photo')

export const photoUploadType = (req: IncomingMessage): PhotoType => {
  const type = header(req, 'content-type').toLowerCase()
  const encoding = header(req, 'content-encoding').toLowerCase()
  if ((type !== 'image/png' && type !== 'image/jpeg') || (encoding && encoding !== 'identity')) {
    return fail(415, 'Expected a JPEG or PNG photo')
  }
  return type
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value
})
const crc32 = (bytes: Buffer) => {
  let value = 0xffffffff
  for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255]
  return (value ^ 0xffffffff) >>> 0
}
const adam7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
const pngDepths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8], 2: [8], 3: [1, 2, 4, 8], 4: [8], 6: [8] }
const pngChannels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

const cleanPng = (bytes: Buffer) => {
  if (!bytes.subarray(0, 8).equals(pngSignature)) return invalid()
  let width = 0, height = 0, depth = 0, color = 0, interlace = 0, paletteSize = 0
  let transparent = false, endOfData = false, end = false, chunks = 0
  const output: Buffer[] = [pngSignature]
  const compressed: Buffer[] = []
  for (let offset = 8; offset < bytes.length;) {
    if (++chunks > 4096 || offset + 12 > bytes.length) return invalid()
    const length = bytes.readUInt32BE(offset)
    if (length > bytes.length - offset - 12) return invalid()
    const chunkEnd = offset + length + 12
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    const data = bytes.subarray(offset + 8, chunkEnd - 4)
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)
      || bytes.readUInt32BE(chunkEnd - 4) !== crc32(bytes.subarray(offset + 4, chunkEnd - 4))) return invalid()
    if (chunks === 1 && type !== 'IHDR') return invalid()
    if (compressed.length && type !== 'IDAT') endOfData = true
    if (type === 'IHDR') {
      if (chunks !== 1 || length !== 13) return invalid()
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      depth = data[8]
      color = data[9]
      interlace = data[12]
      if (!validSize(width, height) || !pngDepths[color]?.includes(depth)
        || data[10] !== 0 || data[11] !== 0 || interlace > 1) return invalid()
    } else if (type === 'PLTE') {
      if (paletteSize || transparent || compressed.length || color === 0 || color === 4
        || length < 3 || length > 768 || length % 3 || (color === 3 && length / 3 > 2 ** depth)) return invalid()
      paletteSize = length / 3
    } else if (type === 'tRNS') {
      if (transparent || compressed.length || (color === 0 ? length !== 2 || data.readUInt16BE() >= 2 ** depth
        : color === 2 ? length !== 6 || data[0] !== 0 || data[2] !== 0 || data[4] !== 0
          : color === 3 ? length === 0 || length > paletteSize : true)) return invalid()
      transparent = true
    } else if (type === 'IDAT') {
      if (endOfData || (color === 3 && !paletteSize)) return invalid()
      compressed.push(data)
    } else if (type === 'IEND') {
      if (length || !compressed.length || chunkEnd !== bytes.length) return invalid()
      end = true
    } else if (type[0] === type[0].toUpperCase() || ['acTL', 'fcTL', 'fdAT'].includes(type)) {
      return invalid()
    }
    // Drop all metadata, including arbitrary profiles, text and camera data.
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) output.push(bytes.subarray(offset, chunkEnd))
    offset = chunkEnd
  }
  if (!end) return invalid()
  const passes = (interlace ? adam7 : [[0, 0, 1, 1]]).map(([x, y, dx, dy]) => {
    const columns = Math.ceil((width - x) / dx)
    const rows = Math.ceil((height - y) / dy)
    return { rows: columns <= 0 ? 0 : rows, stride: Math.ceil(columns * depth * pngChannels[color] / 8) + 1 }
  })
  const expected = passes.reduce((total, { rows, stride }) => total + rows * stride, 0)
  const data = Buffer.concat(compressed)
  let pixels: Buffer
  try {
    // Node returns { buffer, engine } for info:true; the declarations only expose the default return type.
    const result = inflateSync(data, { info: true, maxOutputLength: expected }) as unknown as {
      buffer: Buffer; engine: { bytesWritten: number }
    }
    if (result.engine.bytesWritten !== data.length || result.buffer.length !== expected) return invalid()
    pixels = result.buffer
  } catch {
    return invalid()
  }
  let offset = 0
  for (const { rows, stride } of passes) {
    for (let row = 0; row < rows; row++, offset += stride) if (pixels[offset] > 4) return invalid()
  }
  return Buffer.concat(output)
}

const cleanJpeg = (bytes: Buffer) => {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return invalid()
  let offset = 2, markers = 0, scans = 0
  let progressive = false, restartInterval = 0
  const components = new Map<number, number>()
  const readComponents = new Set<number>()
  const quantization = new Set<number>()
  const huffman = new Set<number>()
  const output = [bytes.subarray(0, 2)]

  while (offset < bytes.length) {
    if (++markers > 1024 || bytes[offset] !== 0xff) return invalid()
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    const start = offset - 2
    if (marker === 0xd9) {
      if (!scans || readComponents.size !== components.size || offset !== bytes.length) return invalid()
      return Buffer.concat([...output, bytes.subarray(start, offset)])
    }
    if (offset + 2 > bytes.length) return invalid()
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || length > bytes.length - offset) return invalid()
    const end = offset + length
    const data = bytes.subarray(offset + 2, end)
    offset = end
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) continue // Strip EXIF, ICC, comments, etc.
    if (marker === 0xc0 || marker === 0xc2) {
      if (components.size || data.length < 6 || data[0] !== 8 || !validSize(data.readUInt16BE(3), data.readUInt16BE(1))) {
        return invalid()
      }
      progressive = marker === 0xc2
      const count = data[5]
      if ((count !== 1 && count !== 3) || data.length !== 6 + count * 3) return invalid()
      let blocks = 0
      for (let i = 6; i < data.length; i += 3) {
        const [component, sampling, table] = data.subarray(i, i + 3)
        const h = sampling >> 4, v = sampling & 15
        if (components.has(component) || h < 1 || h > 4 || v < 1 || v > 4 || table > 3) return invalid()
        components.set(component, table)
        blocks += h * v
      }
      if (blocks > 10) return invalid()
    } else if (marker === 0xdb) {
      if (!data.length || data.length % 65) return invalid()
      for (let i = 0; i < data.length; i += 65) {
        if (data[i] > 3 || data.subarray(i + 1, i + 65).includes(0)) return invalid()
        quantization.add(data[i])
      }
    } else if (marker === 0xc4) {
      for (let i = 0; i < data.length;) {
        if (i + 17 > data.length || ![0, 1, 2, 3, 16, 17, 18, 19].includes(data[i])) return invalid()
        let symbols = 0, remainingCodes = 1
        for (let j = 1; j <= 16; j++) {
          symbols += data[i + j]
          remainingCodes = remainingCodes * 2 - data[i + j]
          if (remainingCodes <= 0) return invalid()
        }
        if (!symbols || symbols > 256 || i + 17 + symbols > data.length) return invalid()
        huffman.add(data[i])
        i += 17 + symbols
      }
      if (!data.length) return invalid()
    } else if (marker === 0xdd) {
      if (data.length !== 2) return invalid()
      restartInterval = data.readUInt16BE()
    } else if (marker === 0xda) {
      const count = data[0]
      if (++scans > 32 || !components.size || !count || count > components.size || data.length !== 4 + 2 * count) return invalid()
      const [first, last, approximation] = data.subarray(data.length - 3)
      if (progressive
        ? first > last || last > 63 || (first === 0 ? last !== 0 : count !== 1)
          || approximation >> 4 > 13 || (approximation & 15) > 13
          || ((approximation >> 4) !== 0 && (approximation >> 4) !== (approximation & 15) + 1)
        : first !== 0 || last !== 63 || approximation !== 0) return invalid()
      const current = new Set<number>()
      for (let i = 1; i < 1 + 2 * count; i += 2) {
        const component = data[i]
        const table = components.get(component)
        if (current.has(component) || table === undefined || !quantization.has(table)
          || (!progressive && readComponents.has(component))
          || ((!progressive || (first === 0 && approximation >> 4 === 0)) && !huffman.has(data[i + 1] >> 4))
          || ((!progressive || first !== 0) && !huffman.has(16 + (data[i + 1] & 15)))) return invalid()
        current.add(component)
        if (first === 0) readComponents.add(component)
      }
      let restart = 0
      while (offset < bytes.length) {
        if (bytes[offset++] !== 0xff) continue
        const markerStart = offset - 1
        while (bytes[offset] === 0xff) offset++
        const next = bytes[offset]
        if (next === 0) offset++ // Escaped 0xff inside coded image data.
        else if (next >= 0xd0 && next <= 0xd7) {
          if (!restartInterval || next !== 0xd0 + (restart++ % 8)) return invalid()
          offset++
        } else {
          offset = markerStart
          break
        }
      }
      if (offset === end) return invalid()
    } else return invalid()
    output.push(bytes.subarray(start, offset))
  }
  return invalid()
}

export const readPhotoUpload = async (req: IncomingMessage, type: PhotoType): Promise<PhotoImage> => {
  const raw = await readBody(req, maxPhotoBytes)
  const sanitized = type === 'image/png' ? cleanPng(raw) : cleanJpeg(raw)
  return { type, base64: sanitized.toString('base64') }
}
