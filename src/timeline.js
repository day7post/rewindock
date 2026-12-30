import { bytes, LIMIT, pool, scope, validTime } from './history.js'

export function upperBound(values, key) {
  let lo = 0, hi = values.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (values[mid] <= key) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function state(row, index = row.index) {
  const entry = row.entries[index]
  if (!entry) return 'later'
  if (row.conflict) return 'collision'
  if (row.entries[index - 1]?.at === entry.at || row.entries[index + 1]?.at === entry.at) return 'tie'
  if (!entry.file) return 'missing'
  if (entry.file.size > LIMIT.payload) return 'large'
  return 'ready'
}

export class Timeline {
  constructor(catalog, dir) {
    this.dir = dir
    this.rows = scope(catalog, dir)
    const counts = new Map()
    for (const row of this.rows) {
      for (const { at } of row.entries) counts.set(at, 1 + (counts.get(at) || 0))
    }
    this.times = Array.from(counts.keys()).sort((a, b) => a - b)
    this.weights = this.times.map(t => counts.get(t))
    this.move(this.times.at(-1))
  }

  // Last save up to and including the requested instant, independently per path.
  move(at) {
    if (!validTime(at)) throw Error('time')
    this.at = at
    this.cursor = upperBound(this.times, at) - 1
    this.ready = 0
    this.size = 0
    for (const row of this.rows) {
      row.index = row.entries.findLastIndex(r => r.at <= at)
      if (state(row) === 'ready') {
        this.ready++
        this.size += row.entries[row.index].file.size
      }
    }
  }
}

// The selected version can be explicitly pinned to an earlier available save.
// A pin outside the current cutoff is ignored and never exports a future save.
export function pick(row, pin) {
  const index = Number.isInteger(pin) && pin >= 0 && pin <= row.index ? pin : row.index
  const status = state(row, index)
  return { name: row.name, index, pinned: index !== row.index, status, entry: row.entries[index], sensitive: row.sensitive }
}

export function equalBytes(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export async function compare(item, current) {
  if (item.status !== 'ready') return item.status
  if (!current) return 'absent'
  if (current.blocked) return 'unknown'
  if (current.size !== item.entry.file.size) return 'changed'
  try {
    const [a, b] = await Promise.all([bytes(item.entry.file), bytes(current)])
    return equalBytes(a, b) ? 'same' : 'changed'
  } catch { return 'unknown' }
}

export async function comparison(items, workspace, progress = () => {}) {
  let n = 0
  return pool(items, async item => {
    const difference = await compare(item, workspace.get(item.name))
    progress(++n, items.length)
    return difference
  }, 3)
}

export function receipt(items, at) {
  return {
    version: 1, cutoff: new Date(at).toISOString(),
    files: items.map(({ name, entry, pinned }) => ({
      path: name, saved: new Date(entry.at).toISOString(), bytes: entry.file.size, pinned
    }))
  }
}

export function parseInstant(value) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/.exec(value)
  const time = Date.parse(value)
  if (!m || !validTime(time) || +m[4] > 23 ||
      new Date(value.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== value.slice(0, 10)) throw Error('time')
  return time
}
