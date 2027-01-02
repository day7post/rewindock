import test from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, readHistory } from '../src/history.js'
import { Timeline, pick, state, selection } from '../src/timeline.js'
import { findSaves } from '../src/search.js'
import { diff } from '../src/preview.js'
import { bucket, random, shuffle } from './generate.js'

test('export plans are rebuilt from the live cutoff even when a previous view remains painted', async () => {
  const rand = random(505)
  const data = Array.from({length: 75},(_,i) => bucket(String(i),'file:///x/'+i,
    Array.from({length: 13},(_,j) => [j*100+i, rand(12) ? String(i*j) : null]))).flat()
  const tl = new Timeline(await readHistory(data),'/x/')
  for (let n=0; n < 1000; n++) {
    const names = new Set(tl.rows.filter(() => rand(2)).map(row => row.name))
    const pins = new Map(tl.rows.filter(() => rand(4) === 0).map(row => [row.name,rand(13)]))
    tl.move(rand(1500))
    const exported = selection(tl,names,pins)
    for (const item of exported) {
      assert.ok(names.has(item.name))
      assert.ok(item.entry.at <= tl.at)
      assert.ok(item.entry.file)
    }
    const expected = tl.rows.filter(r => names.has(r.name)).map(r => {
      const cutoff = r.entries.filter(e => e.at <= tl.at)
      return cutoff[pins.get(r.name)] || cutoff.at(-1)
    }).filter(e => e?.file)
    assert.deepEqual(exported.map(i=>i.entry),expected)
  }
})

test('visible pins survive equality and every valid cutoff, never time-travel into a future revision', async () => {
  const rand = random(421)
  for (let trial = 0; trial < 40; trial++) {
    const n = 1 + rand(60)
    const versions = Array.from({length:n}, (_,i) => [i*15, 'v'+i])
    const tl = new Timeline(await readHistory(bucket('a','file:///folder/a',shuffle(versions,rand))),'/folder/')
    for (let pin = 0; pin < n; pin++) for (let i = 0; i < n; i++) {
      tl.move(i*15+rand(15))
      const hit = pick(tl.rows[0],pin)
      assert.equal(hit.pinned,pin <= i)
      assert.equal(hit.index,Math.min(pin,i))
      assert.ok(hit.entry.at <= tl.at)
    }
  }
})

test('random seeks across checkpoint boundaries preserve whole simultaneous groups and byte counts', () => {
  const rand = random(458)
  for (const n of [1,4,255,256,257,511,512,513,1037]) {
    const tracks = Array.from({length:n}, (_, id) => ({
      path:'/a/file'+id,
      entries:Array.from({length:18}, (_, j) => ({ at:j*17+rand(3), file:rand(16) ? {size:rand(65)} : null }))
    }))
    const tl = new Timeline({folders:[{dir:'/a/'}],tracks},'/a/')
    assert.ok(tl.checkpoints.reduce((n,v) => n+v.byteLength,0) <= 8*1024**2)
    for (let i = 0; i < 120; i++) {
      const at = rand(320)
      tl.move(at)
      let size = 0, ready = 0
      for (const row of tl.rows) {
        assert.equal(row.index,row.entries.findLastIndex(e => e.at <= at))
        if (state(row)==='ready') { size += row.entries[row.index].file.size; ready++ }
      }
      assert.equal(tl.size,size)
      assert.equal(tl.ready,ready)
    }
  }
})

test('literal search reports only latest matching paths with exact one-based line numbers and no text', async () => {
  const rand = random(300)
  for (const token of ['中文', '🐳', '^foo.*$', 'a+b?', '0xAF', 'MixedCase', 'a|b', '<script>']) {
    const files = [], expected = []
    for (let i=0; i<31; i++) {
      const path = 'p'+String(i).padStart(2,'0')+'.js'
      const saves = []
      let hit
      for (let j=0; j<8; j++) {
        const line = 1+rand(15)
        const match = !rand(4)
        if (match) hit = { name:path, at:j, line }
        saves.push([j,'row\r\n'.repeat(line-1)+(match ? 'start '+token+' end' : 'none')])
      }
      if (hit) expected.push(hit)
      files.push(...bucket(String(i),'file:///project/'+path, shuffle(saves,rand)))
    }
    const tl = new Timeline(await readHistory(shuffle(files,rand)),'/project/')
    tl.move(0)
    const { hits } = await findSaves(tl.rows,token)
    assert.deepEqual(hits,expected)
    assert.equal(tl.at,0)
    assert.ok(!JSON.stringify(hits).includes(token))
  }
})

test('sensitive, tied, large, binary, unreadable and cancelled search inputs do not leak through results', async () => {
  const payload = ['.env', 'prod.pem', 'secrets.json', 'id_rsa', '.ssh/config', '.docker/config.json', '.cargo/credentials.toml', 'prod.tfstate.backup', '．ｅｎｖ.local']
  const files = payload.flatMap((name,i) => bucket(String(i),'file:///x/'+name,[[10,'secret']]))
  let reads=0
  for (const f of files) if (!f.path.endsWith('entries.json')) {
    const original=f.read
    f.read=() => { reads++; return original() }
  }
  const tl=new Timeline(await readHistory(files),'/x/')
  assert.equal((await findSaves(tl.rows,'secret')).hits.length,0)
  const signal=AbortSignal.abort()
  assert.equal((await findSaves(tl.rows,'secret',{includePrivate:true,signal})).hits.length,0)
  assert.equal(reads,0)
  assert.equal((await findSaves(tl.rows,'secret',{includePrivate:true})).hits.length,payload.length)
  assert.equal(reads,payload.length)
  const b = new Timeline(await readHistory([
    ...bucket('aa','file:///x/binary',[[10,'\0secret']]),
    ...bucket('bb','file:///x/missing',[[20,null]]),
    ...bucket('cc','file:///x/tie',[[5,'secret'],[5,'secret']]),
    ...bucket('dd','file:///x/large',[[3,'secret']]),
    ...bucket('ee','file:///x/unreadable',[[0,'secret']])
  ]),'/x/')
  b.rows.find(row => row.name==='large').entries[0].file.size=LIMIT.preview+1
  b.rows.find(row => row.name==='unreadable').entries[0].file.read=() => { throw Error() }
  const report=await findSaves(b.rows,'secret')
  assert.equal(report.skipped,6)
  assert.equal(report.hits.length,0)
  for (const invalid of ['\r','\n','a\nb','']) await assert.rejects(findSaves(b.rows,invalid),/query/)
})

test('bounded Myers edit distance is minimal on all small binary alphabets, fallback is lossless', () => {
  const words = Array.from({length:63},(_,i) => (i+1).toString(2).slice(1).split(''))
  for (const a of words) for (const b of words) {
    let dist=Array.from({length:b.length+1},(_,i)=>i)
    for (let i=1;i<=a.length;i++) {
      const next=[i]
      for (let j=1;j<=b.length;j++) next[j]=a[i-1]===b[j-1] ? dist[j-1] : 1+Math.min(next[j-1],dist[j])
      dist=next
    }
    const cost=diff(a,b).reduce((sum,[mode,lines]) => sum+(mode ? lines.length : 0),0)
    assert.equal(cost,dist.at(-1))
  }
  for (const n of [400,401,501,950,5000]) {
    const a=Array(n).fill('old'), b=Array(n).fill('new')
    const edits=diff(a,b)
    assert.deepEqual(edits.filter(([mode]) => mode!==1).flatMap(([,s])=>s),a)
    assert.deepEqual(edits.filter(([mode]) => mode!==-1).flatMap(([,s])=>s),b)
  }
})
