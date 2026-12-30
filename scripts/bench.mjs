// Compare identical snapshot transitions, including each file's revision, count
// and byte total. No I/O, DOM creation, parsing, or ZIP time is claimed here.
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { arch, cpus, platform } from 'node:os'
import { Timeline, state, upperBound } from '../src/timeline.js'
import { scope } from '../src/history.js'
import { random } from '../test/generate.js'

const seed = 6224, rand = random(seed)
const files = 4096, saves = 50, steps = 384, repeats = 7
const dir = '/work/'
const catalog = { folders: [{ dir }], tracks: Array.from({ length: files }, (_, i) => ({
  path: dir + i + '.js', entries: Array.from({length: saves}, (_, j) => ({
    at: j * files + i, file: { size: 50 + rand(10000) }
  }))
})) }

// Direct predecessor lookup from the first implementation. Uses the already
// sorted per-path entries, skips I/O, and makes no per-query copies.
function scan(tl, at) {
  tl.at = at
  tl.cursor = upperBound(tl.times, at) - 1
  tl.ready = 0
  tl.size = 0
  for (const row of tl.rows) {
    row.index = row.entries.findLastIndex(r => r.at <= at)
    if (state(row) === 'ready') {
      tl.ready++
      tl.size += row.entries[row.index].file.size
    }
  }
}

// A second comparator gets a binary search per file, with timestamps already
// in plain arrays. This separates the value of a global event index from
// merely replacing the original per-file reverse scan with binary search.
function perFile(tl, at) {
  tl.cursor = upperBound(tl.times, at) - 1
  tl.ready = 0
  tl.size = 0
  for (const row of tl.rows) {
    row.index = upperBound(row.stamps, at) - 1
    if (state(row) === 'ready') {
      tl.ready++
      tl.size += row.entries[row.index].file.size
    }
  }
}

const start = performance.now()
const timeline = new Timeline(catalog, dir)
const buildMs = performance.now() - start
const base = { times: timeline.times, rows: scope(catalog, dir) }
const binary = { times: timeline.times, rows: scope(catalog, dir) }
for (const row of binary.rows) row.stamps = row.entries.map(e => e.at)
const max = files * saves - 1
const sequences = {
  scrub: Array.from({ length: steps }, (_, i) => (max >> 1) + (i < steps/2 ? i : steps-i)),
  random: Array.from({ length: steps }, () => rand(max))
}
function measure(tl, move, sequence) {
  move(tl, sequence[0] - 1)
  let result = 0, ms = 0, batches = 0
  const start = performance.now()
  // Amortize timer resolution on the indexed path. Both paths use exactly
  // the same sequence. Normalize to milliseconds per batch of 384 seeks.
  do {
    result = 0
    for (const at of sequence) {
      move(tl, at)
      result += tl.ready + tl.size + tl.cursor
    }
    batches++
    ms = performance.now() - start
  } while (ms < 60)
  return { ms: ms / batches, result }
}
const run = (tl, at) => tl.move(at)
const median = list => list.sort((a,b) => a - b)[Math.floor(list.length / 2)]
const results = {}
for (const [load, seq] of Object.entries(sequences)) {
  const old = [], indexed = [], optimized = []
  for (const at of seq) {
    scan(base, at)
    perFile(binary, at)
    run(timeline, at)
    assert.equal(timeline.ready, base.ready)
    assert.equal(timeline.size, base.size)
    assert.equal(timeline.cursor, base.cursor)
    for (let i = 0; i < files; i++) {
      assert.equal(timeline.rows[i].index, base.rows[i].index)
      assert.equal(binary.rows[i].index, base.rows[i].index)
    }
  }
  for (let trial = -1; trial < repeats; trial++) {
    const a = () => measure(base, scan, seq), b = () => measure(timeline, run, seq)
    const [x,y] = trial % 2 ? [a(), b()] : [b(), a()].reverse()
    const z = measure(binary,perFile,seq)
    assert.equal(x.result, y.result)
    assert.equal(z.result, y.result)
    if (trial >= 0) { old.push(x.ms); optimized.push(y.ms); indexed.push(z.ms) }
  }
  results[load] = { scanMs: median(old), binaryMs: median(indexed), moveMs: median(optimized),
    speedup: median(old) / median(optimized), vsBinary: median(indexed) / median(optimized) }
}
console.log(JSON.stringify({ platform: platform(), arch: arch(), cpu: cpus()[0].model.trim(), node: process.version,
  files, saves, steps, repeats, seed, buildMs, results }, null, 2))
