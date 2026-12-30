import test from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, readHistory } from '../src/history.js'
import { Timeline, state, pick, parseInstant, upperBound, receipt, compare } from '../src/timeline.js'
import { diff, preview } from '../src/preview.js'
import { bucket, random, file, shuffle, makeItem } from './generate.js'

test('generated arbitrary seeks and pins agree with full independent enumeration for every row', async () => {
  const rand = random(313)
  for (let round = 0; round < 50; round++) {
    const input = [], reference = new Map()
    for (let f = 0; f < 5 + rand(20); f++) {
      const name = 'src/f' + f
      const list = Array.from({ length: 1 + rand(30) }, (_, i) => [rand(80), rand(12) ? 'A'.repeat(rand(50)) : null, 's' + i])
      reference.set(name, list)
      input.push(...bucket(String(f), 'file:///work/' + name, list))
    }
    const tl = new Timeline(await readHistory(shuffle(input, rand)), '/work/')
    assert.equal(tl.weights.reduce((a, b) => a+b), [...reference.values()].flat().length)
    for (const at of [0, 1, 79, 80, ...Array.from({length:64}, () => rand(100)), ...tl.times.slice().reverse()]) {
      tl.move(at)
      assert.equal(tl.cursor, tl.times.filter(time => time <= at).length - 1)
      let count = 0, size = 0
      for (const row of tl.rows) {
        const original = reference.get(row.name).filter(([t]) => t <= at)
        const latest = Math.max(...original.map(([t]) => t))
        const selected = original.filter(([t]) => t === latest)
        const expected = !selected.length ? 'later' : selected.length > 1 ? 'tie' : selected[0][1] === null ? 'missing' : 'ready'
        const item = pick(row)
        assert.equal(item.status, expected)
        if (expected === 'ready') {
          assert.equal(item.entry.at, latest)
          assert.equal(item.entry.id, selected[0][2])
          count++
          size += selected[0][1].length
        }
        const index = rand(row.entries.length + 4) - 2
        const pinned = pick(row, index)
        assert.ok(!pinned.entry || pinned.entry.at <= at)
        if (pinned.pinned) assert.equal(pinned.entry, row.entries[index])
      }
      assert.equal(tl.ready, count)
      assert.equal(tl.size, size)
    }
  }
})

test('exhaustive finite model covers ordering, ties, absent payloads, empty files and both seek directions', async () => {
  // Every word over {t=1,2,3} x {available,missing} of length 1 to 4.
  for (let length = 1; length <= 4; length++) for (let word = 0; word < 6 ** length; word++) {
    const entries = Array.from({length}, (_, i) => {
      const v = Math.floor(word / (6 ** i)) % 6
      return [1 + v % 3, v < 3 ? '' : null]
    })
    const tl = new Timeline(await readHistory(bucket('d', 'file:///repo/file', entries)), '/repo/')
    for (const t of [0,1,2,3,4,3,2,1,0,4]) {
      tl.move(t)
      const row = tl.rows[0], valid = entries.filter(([s]) => s <= t)
      const max = Math.max(...valid.map(([s]) => s))
      const hits = valid.filter(([s]) => s === max)
      assert.equal(state(row), !hits.length ? 'later' : hits.length > 1 ? 'tie' : hits[0][1] === null ? 'missing' : 'ready')
      assert.ok(!valid.length || pick(row).entry.at === max)
    }
  }
})

test('upper bound equals size of the closed prefix including duplicates', () => {
  const rand = random(47)
  for (let t = 0; t < 5000; t++) {
    const a = Array.from({length: rand(300)}, () => rand(20)).sort((a,b) => a-b)
    const target = rand(30) - 5
    assert.equal(upperBound(a,target), a.filter(v => v <= target).length)
  }
})

test('ISO instants are explicit, finite, calendar-valid and round-trip across zone offsets', () => {
  const rand = random(832)
  for (let trial = 0; trial < 1500; trial++) {
    const t = 86_400_000 + rand(2 ** 32) * 1000 + rand(1000)
    for (const offset of [-660, 0, 330, 840]) {
      const date = new Date(t + offset * 60000).toISOString()
      const pad = n => String(Math.abs(n)).padStart(2,'0')
      const zone = (offset < 0 ? '-' : '+') + pad(Math.trunc(offset / 60)) + ':' + pad(offset % 60)
      assert.equal(parseInstant(date.slice(0,-1) + zone), t)
    }
  }
  for (const input of ['2023-02-29','2024-02-31','2026-13-01','2026-03-32','2026-09-31']) {
    assert.throws(() => parseInstant(input + 'T11:00:00Z'))
  }
  for (const suffix of ['','Zz','.0001Z','+25:00','-08:60']) assert.throws(() => parseInstant('2024-02-29T11:00:00' + suffix))
})

test('multi-source identical timestamps are ambiguous, never silently recovered; receipts contain no absolute paths', async () => {
  const rand = random(105)
  for (let i = 0; i < 130; i++) {
    const t = 2 + rand(42000)
    const info = await readHistory(shuffle([
      ...bucket('a','file:///hidden/name/x',[[t-1,'prior'],[t,'ab']]),
      ...bucket('b','file:///hidden/name/x',[[t,'x']])
    ], rand))
    const tl = new Timeline(info, '/hidden/name/')
    const row = tl.rows[0]
    assert.equal(state(row), 'tie')
    const old = pick(row,0)
    assert.equal(old.status, 'ready')
    assert.ok(!JSON.stringify(receipt([old],t)).includes('hidden'))
  }
})

test('comparison is byte exact for arbitrary binary files and unreadable is distinct from absent', async () => {
  const rand = random(99)
  for (let k = 0; k < 512; k++) {
    const bytes = Uint8Array.from({length:k}, () => rand(256))
    const a = makeItem('f',bytes)
    assert.equal(await compare(a,file('f',bytes.slice())), 'same')
    const b = bytes.length ? bytes.slice() : new Uint8Array(1)
    b[rand(b.length)] ^= 1 + rand(255)
    assert.equal(await compare(a,file('f',b)), 'changed')
    assert.equal(await compare(a), 'absent')
    assert.equal(await compare(a,{size:k, read() { throw Error() }}), 'unknown')
    assert.equal(await compare(a,{blocked:true}), 'unknown')
  }
})

test('rendering diff operations can reproduce each side without mutating or losing CRLF and final line boundaries', () => {
  const rand = random(1000)
  const make = () => Array.from({length:rand(40)}, () => ['a\n','b\n','x\r\n','汉字🧪\n','\n','a'][rand(6)])
  for (let i = 0; i < 3000; i++) {
    const left = make(), right = make(), ops = diff(left, right)
    assert.deepEqual(ops.filter(([mode]) => mode <= 0).flatMap(([,a]) => a), left)
    assert.deepEqual(ops.filter(([mode]) => mode >= 0).flatMap(([,a]) => a), right)
  }
  for (const text of ['\n','\r\n','a\nb\n','a','\ufeffone','x'.repeat(8192),'']) {
    assert.equal(preview(new TextEncoder().encode(text)).lines.join(''), text)
  }
  for (const data of [new Uint8Array([0]), new Uint8Array([0xff,0xfe]), new Uint8Array([1,2,3])])
    assert.equal(preview(data).reason,'binary')
  assert.equal(preview(new Uint8Array(LIMIT.preview+1)).reason, 'long')
})
