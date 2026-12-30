import JSZip from 'jszip'
import { LIMIT, bytes, portable, conflicts, validTime } from './history.js'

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

export async function archive(items, progress = () => {}) {
  validate(items)
  const zip = new JSZip()
  let n = 0
  for (const { name, entry } of items) {
    const date = new Date(Math.max(Date.UTC(1980, 0), Math.min(Date.UTC(2107, 11, 31, 23, 59, 58), entry.at)))
    zip.file(name, await bytes(entry.file), { date, createFolders: false })
    progress(++n, items.length)
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' })
}
