import { LIMIT, bytes, portable, conflicts, validTime, utf8 } from './history.js'

export function validate(items) {
  if (!items.length || items.length > LIMIT.files) throw Error('count')
  if (conflicts(items.map(i => i.name)).size) throw Error('collision')
  let total = 0
  for (const { name, entry, status } of items) {
    if (status !== 'ready' || !portable(name) || !entry?.file || !validTime(entry.at)) throw Error('invalid')
    const n = entry.file.size
    if (!Number.isSafeInteger(n) || n < 0 || n > LIMIT.payload || (total += n) > LIMIT.archive) throw Error('large')
  }
  return total
}

// ZIP32 STORE only. No archive parser, codecs, platform extras or name guessing.
// Names are UTF-8 and relative. CRC is the standard ZIP payload checksum.
const lut = Uint32Array.from({ length: 256 }, (_, x) => {
  for (let i = 0; i < 8; i++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
  return x
})

export async function archive(items, progress = () => {}) {
  const size = validate(items)
  const names = items.map(i => utf8.encode(i.name))
  const head = names.reduce((sum, name) => sum + name.length, 0)
  const directory = size + head + 30 * items.length
  const end = directory + head + 46 * items.length
  const out = new Uint8Array(end + 22)
  const view = new DataView(out.buffer)
  const u16 = (i,n) => view.setUint16(i,n,true)
  const u32 = (i,n) => view.setUint32(i,n,true)
  let local = 0, central = directory
  for (let i = 0; i < items.length; i++) {
    const { entry } = items[i], name = names[i]
    const data = await bytes(entry.file)
    const date = new Date(Math.max(Date.UTC(1980,0), Math.min(Date.UTC(2107,11,31,23,59,58), entry.at)))
    let crc = -1
    for (let j=0; j<data.length; j++) crc = (crc >>> 8) ^ lut[(crc ^ data[j]) & 255]
    u32(local, 0x04034b50)
    u16(local+4, 20)
    u16(local+6, 0x800)
    u16(local+10, date.getUTCHours()<<11 | date.getUTCMinutes()<<5 | date.getUTCSeconds()>>1)
    u16(local+12, (date.getUTCFullYear()-1980)<<9 | (date.getUTCMonth()+1)<<5 | date.getUTCDate())
    u32(local+14, ~crc)
    u32(local+18, data.length)
    u32(local+22, data.length)
    u16(local+26, name.length)
    out.set(name,local+30)
    out.set(data,local+30+name.length)
    u32(central, 0x02014b50)
    u16(central+4, 20)
    out.copyWithin(central+6,local+4,local+30)
    u32(central+42, local)
    out.set(name,central+46)
    local += 30 + name.length + data.length
    central += 46 + name.length
    progress(i+1,items.length)
  }
  if (local !== directory || central !== end) throw Error('changed')
  u32(end, 0x06054b50)
  u16(end+8, items.length)
  u16(end+10, items.length)
  u32(end+12, end-directory)
  u32(end+16, directory)
  return out
}
