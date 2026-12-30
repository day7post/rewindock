import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { LIMIT } from '../src/history.js'
import { archive, validate } from '../src/archive.js'
import { makeItem, random } from './generate.js'

// Independent central-directory reader. A separate Python test also opens each
// distribution with the standard library instead of any production parser.
function inspect(data) {
  const buf = Buffer.from(data), end = buf.length - 22
  const u16 = i => buf.readUInt16LE(i), u32 = i => buf.readUInt32LE(i)
  assert.equal(u32(end), 0x06054b50)
  let p = u32(end + 16)
  assert.equal(p + u32(end + 12), end)
  const out = []
  for (let i = 0; i < u16(end + 10); i++) {
    assert.equal(u32(p), 0x02014b50)
    const offset = u32(p + 42), len = u16(p + 28)
    const name = buf.toString('utf8', p + 46, p + 46 + len)
    if (/[^\x00-\x7f]/.test(name)) assert.ok(u16(p + 8) & 0x800)
    assert.equal(u32(offset), 0x04034b50)
    assert.equal(buf.toString('utf8', offset + 30, offset + 30 + u16(offset + 26)), name)
    assert.equal(u16(offset + 6), u16(p + 8))
    const start = offset + 30 + u16(offset + 26) + u16(offset + 28)
    assert.equal(u16(p + 10), 0)
    assert.equal(u16(offset + 8), 0)
    const body = buf.subarray(start, start + u32(p + 20))
    // The gzip trailer exposes zlib's CRC32 even on Node 22.0.0, where
    // the standalone zlib.crc32 export is unavailable.
    const gzip = gzipSync(body, { level: 0 })
    assert.equal(gzip.readUInt32LE(gzip.length - 8), u32(p + 16))
    assert.equal(u32(offset + 14), u32(p + 16))
    assert.equal(u32(offset + 18), body.length)
    assert.equal(u32(offset + 22), body.length)
    assert.equal(body.length, u32(p + 24))
    out.push([name, new Uint8Array(body)])
    p += 46 + len + u16(p + 30) + u16(p + 32)
  }
  assert.equal(p, end)
  return out
}

test('round-trip arbitrary payloads, empty files, Unicode paths and dates, including the ZIP date boundaries', async () => {
  const rand = random(117)
  for (let trial = 0; trial < 120; trial++) {
    const expected = Array.from({ length: 1 + rand(22) }, (_, i) => [
      ['空格 甲/','é/','目录/🎣/','', 'a/b/'][rand(5)] + i + '.txt',
      Uint8Array.from({length: i ? rand(5000) : 0}, () => rand(256))
    ])
    const items = expected.map(([name,data], i) => makeItem(name, data,
      [0, Date.UTC(1980,0,1), Date.UTC(2108,0,1), 253402300799999, rand(2 ** 32) * 1000][i % 5]))
    const calls = []
    const first = await archive(items, (n, total) => calls.push([n,total]))
    assert.deepEqual(inspect(first), expected)
    assert.deepEqual(first, await archive(items))
    assert.deepEqual(calls, items.map((_,i) => [i+1,items.length]))
  }
})

test('both ZIP headers agree with zlib across empty, byte and multi-block payloads', async () => {
  const rand = random(2200)
  for (const size of [0, 1, 2, 255, 256, 257, 16383, 16384, 16385, 65534, 65535, 65536, 65537, 131073]) {
    const data = Uint8Array.from({ length: size }, () => rand(256))
    const zip = await archive([makeItem('check.bin', data)])
    assert.deepEqual(inspect(zip), [['check.bin', data]])
  }
})

test('size, name, time and collision failures stop export before any payload read', async () => {
  let reads = 0
  function fake(name, size = 0, at = 1) {
    return { name, status: 'ready', entry: { at, file: { size, read() { reads++ } } } }
  }
  for (const name of ['../x', 'a//z', 'q/./a','A:foo','a/.git/config','a\\b','/root','x.']) {
    await assert.rejects(archive([fake('x'),fake(name)]))
  }
  for (const paths of [['a','a/b'], ['x/a','x/A'], ['a/b','a/B/foo'], ['A','a'], ['é','é'], ['x','x']]) {
    await assert.rejects(archive(paths.map(p => fake(p))))
  }
  for (const n of [NaN, 1.2, -1, Infinity, LIMIT.payload+1]) await assert.rejects(archive([fake('x',n)]))
  for (const t of [NaN, 1.2, -1, Infinity, 253402300800000]) await assert.rejects(archive([fake('x',0,t)]))
  assert.throws(() => validate([]))
  assert.throws(() => validate(Array.from({length:5}, (_,i) => fake('a'+i, LIMIT.payload))))
  assert.throws(() => validate(new Array(LIMIT.files + 1)))
  assert.equal(reads,0)
})

test('for every changed input length an archive fails closed', async () => {
  for (let i = 0; i < 100; i++) {
    const item = makeItem('test.txt', new Uint8Array(i))
    item.entry.file.size += i + 1
    await assert.rejects(archive([item]), /changed/)
  }
})
