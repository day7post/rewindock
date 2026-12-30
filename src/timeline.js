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

// The shared dense vector stores the number of included saves for each path.
// A zero is "no version yet". Keeping it dense lets a jump copy one checkpoint.
class Row {
  constructor(row, counts, id) {
    this.name = row.name
    this.entries = row.entries
    this.sensitive = row.sensitive
    this.conflict = row.conflict
    this.counts = counts
    this.id = id
  }
  get index() { return this.counts[this.id] - 1 }
}

export class Timeline {
  constructor(catalog, dir) {
    this.dir = dir
    const paths = scope(catalog, dir)
    this.active = new Uint32Array(paths.length)
    this.rows = paths.map((row,i) => new Row(row, this.active, i))
    const counts = new Map()
    for (const row of this.rows) {
      for (const { at } of row.entries) counts.set(at, 1 + (counts.get(at) || 0))
    }
    this.times = Array.from(counts.keys()).sort((a, b) => a - b)
    this.weights = this.times.map(t => counts.get(t))
    const n = this.times.length
    this.ends = new Uint32Array(n)
    this.available = new Uint32Array(n)
    this.totals = new Float64Array(n)
    let length = 0
    for (let i = 0; i < n; i++) {
      counts.set(this.times[i], length)
      this.ends[i] = length += this.weights[i]
    }
    this.events = new Uint32Array(length)
    for (const row of this.rows) for (const { at } of row.entries) {
      const position = counts.get(at)
      this.events[position] = row.id
      counts.set(at, position + 1)
    }
    // At most 8 MiB of optional checkpoints regardless of the input dimensions.
    const capacity = Math.floor((8 * 1024 ** 2) / this.active.byteLength)
    this.stride = Math.max(256, Math.ceil(length / Math.max(1, capacity)))
    this.checkpoints = []
    let ready = 0, size = 0
    this.position = 0
    for (let i = 0; i < n; i++) {
      while (this.position < this.ends[i]) {
        const id = this.events[this.position++], row = this.rows[id]
        if (state(row) === 'ready') { ready--; size -= row.entries[row.index].file.size }
        this.active[id]++
        if (state(row) === 'ready') { ready++; size += row.entries[row.index].file.size }
        if (capacity && this.position % this.stride === 0) this.checkpoints.push(this.active.slice())
      }
      this.available[i] = ready
      this.totals[i] = size
    }
    this.move(this.times.at(-1))
  }

  // Last save up to and including the requested instant, independently per path.
  move(at) {
    if (!validTime(at)) throw Error('time')
    this.at = at
    this.cursor = upperBound(this.times, at) - 1
    this.ready = this.available[this.cursor] ?? 0
    this.size = this.totals[this.cursor] ?? 0
    const target = this.ends[this.cursor] ?? 0
    if (Math.abs(target - this.position) > this.stride) {
      const block = Math.floor(target / this.stride)
      if (block) this.active.set(this.checkpoints[block - 1])
      else this.active.fill(0)
      this.position = block * this.stride
    }
    while (this.position < target) this.active[this.events[this.position++]]++
    while (this.position > target) this.active[this.events[--this.position]]--
  }
}

// The selected version can be explicitly pinned to an earlier available save.
// A pin outside the current cutoff is ignored and never exports a future save.
export function pick(row, pin) {
  const pinned = Number.isInteger(pin) && pin >= 0 && pin <= row.index
  const index = pinned ? pin : row.index
  const status = state(row, index)
  return { name: row.name, index, pinned, status, entry: row.entries[index], sensitive: row.sensitive }
}

// Re-read the cursor at the instant of export. The list view may still be
// waiting for a debounced paint while the user is dragging the playhead.
export function selection(tl, names, pins) {
  const items = []
  for (const row of tl.rows) {
    if (!names.has(row.name)) continue
    const item = pick(row, pins.get(row.name))
    if (item.status === 'ready') items.push(item)
  }
  return items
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
