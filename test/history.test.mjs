import test from 'node:test'
import assert from 'node:assert/strict'
import { resource, portable, segment, sensitive, conflicts, readHistory, fragmentCatalog, scope, LIMIT } from '../src/history.js'
import { Timeline, pick } from '../src/timeline.js'
import { random, shuffle, file, bucket } from './generate.js'

test('generated URI components decode exactly once, including drive letters, emoji and percent signs', () => {
  const rand = random(17)
  for (let i = 0; i < 800; i++) {
    const tail = Array.from({ length: 1 + rand(8) }, () => ['汉字', '👩🏽‍💻', 'café', 'a# ', 'k%2F', 'é', 'π'][rand(7)] + rand(99))
    const encoded = tail.map(encodeURIComponent).join('/')
    for (const [prefix, root] of [
      ['file:///', '/'], ['file:///d%3a/','D:/'], ['file://nas/','file://nas/'],
      ['vscode-remote://ssh-remote%2Blab/','vscode-remote://ssh-remote+lab/']
    ]) assert.deepEqual(resource(prefix + encoded), { path: root + tail.join('/'), root })
  }
})

test('path domains reject separators, hidden directional controls, dot segments and device aliases at every position', () => {
  const rand = random(38)
  const rejected = ['.', '..', '．．', 'CON', 'aux.a', 'nUL .txt', 'Lpt¹', 'Com2.log',
    'z.', 'x ', 'z\0a', 'c:', 'a:b', 'a\\b', 'q|m', 'test?', 'x"y', 'a∕*', 'x／y',
    'a\u202ev', '\u2066abc', '.GIT', '.svn', '汉'.repeat(86)]
  for (const part of rejected) for (let i = 0; i < 12; i++) {
    const parts = Array(1 + rand(10)).fill('src')
    parts.splice(rand(parts.length + 1), 0, part)
    assert.equal(portable(parts.join('/')), false, part)
    assert.throws(() => resource('file:///work/' + parts.map(encodeURIComponent).join('/')), undefined, part)
  }
  for (const value of ['file:///a/%2f/b', 'file:///a/%5c/b', 'file:///a//b', 'file:///a/#b',
    'http://host/file', 'file://bad@host/file', 'vscode-remote:///dir/a', 'file:///a/%', '', null, 7]) {
    assert.throws(() => resource(value))
  }
  for (const path of ['/root','a//b','x/','x'.repeat(300), 'a/'.repeat(130) + 'b']) assert.ok(!portable(path))
  assert.equal(segment('a\udc00'), false)
})

test('all conflicting leaves are blocked regardless of insertion order, fanout or unicode spelling', () => {
  const norm = s => s.normalize('NFKC').toUpperCase()
  const rand = random(402)
  for (let n = 1; n <= 64; n++) {
    const paths = ['A', 'a-1', 'COUPE', 'é', 'é', 'normal', 'aX', ...Array.from({ length: n }, (_, i) => 'a/' + i + '/f')]
    for (let k = 0; k < 8; k++) {
      const input = shuffle(paths, rand)
      const expected = input.filter((x, i) => input.some((y, j) => i !== j &&
        ((norm(x) + '/').startsWith(norm(y) + '/') || (norm(y) + '/').startsWith(norm(x) + '/'))))
      assert.deepEqual(conflicts(input), new Set(expected))
    }
  }
})

test('exact folder boundaries, authority and slash roots never co-mingle', async () => {
  const all = []
  for (const [i, prefix] of ['file:///work/', 'file:///work-2/', 'file:///workspace/',
    'file://box/work/', 'vscode-remote://ssh-remote%2Bbox/work/', 'file:///c%3A/work/'].entries()) {
    for (let j = 0; j < 17; j++) all.push(...bucket(i + '-' + j, prefix + 'inner/f' + j, [[j, 'src']]))
  }
  const c = await readHistory(all)
  for (const { dir, count } of c.folders) {
    const rows = scope(c, dir)
    assert.equal(rows.length, count)
    assert.ok(rows.every(row => portable(row.name)))
  }
  assert.equal(scope(c, '/work/').length, 17)
  assert.equal(scope(c, '/').length, 51)
  assert.throws(() => scope(c, '/work'))
  assert.throws(() => scope(c, '/w/'))
  assert.equal(c.total, 102)
})

test('malformed indexes cannot open arbitrary files, forge sibling IDs, or become a partial snapshot', async () => {
  const invalid = [null, 'text', {}, [], { version: 7, resource: 'file:///x', entries: [] }]
  const record = e => ({ version: 1, resource: 'file:///a/file.ts', entries: [{ id: 'okay.ts', timestamp: 2 }, e] })
  for (const id of ['../a','/x','a\\b','entries.json','ENTRIES.JSON','.', '..', null, 3, 'okay.ts', 'x\u0000x']) invalid.push(record({ id, timestamp: 3 }))
  for (const t of [-1, 2.5, '2', null, undefined, false, 253402300800000, 1e90]) invalid.push(record({ id: 'next', timestamp: t }))
  let reads = 0
  const files = invalid.flatMap((doc, i) => [
    file(i + '/entries.json', JSON.stringify(doc)),
    { path: i + '/okay.ts', size: 12, read() { reads++ } }
  ])
  files.push({ path: 'overflow/entries.json', size: LIMIT.listing + 1, read() { reads++ } })
  const c = await readHistory(files)
  assert.equal(c.total, 0)
  assert.equal(c.issues.schema, invalid.length)
  assert.equal(c.issues.large, 1)
  assert.equal(reads, 0)
  await assert.rejects(readHistory([file('d/a', ''), file('d/a', '')]), /duplicate/)
})

test('partial index flushes expose only identifiable unlinked blobs without assigning original paths', async () => {
  for (let n = 1; n <= 50; n++) {
    const set = Array.from({ length: n }, (_, i) => ({ ...file('-aaa/' + String(i).padStart(4,'0') + '.js', 'x'), modified: n - i }))
    const files = [...set, file('-aaa/notes.md','no'), file('other/logo.png','no')]
    if (n % 2 === 0) files.push(...bucket('-aaa', 'file:///example/private.js', [[0, 'known', 'keep.js']]))
    else files.push(file('-aaa/entries.json', '{'))
    const info = await readHistory(files)
    assert.equal(info.fragments.length, n)
    assert.equal(info.total, n % 2 === 0 ? 1 : 0)
    const timeline = new Timeline(fragmentCatalog(info), 'Unlinked/')
    for (const row of timeline.rows) {
      const item = pick(row)
      assert.ok(item.sensitive)
      assert.equal(item.entry.at, item.entry.file.modified)
      assert.ok(item.name.startsWith('-aaa/'))
      assert.ok(!item.name.includes('private'))
    }
  }
})

test('known sensitive path components opt out, including a selected sensitive ancestor', async () => {
  for (const frag of ['.env.local','.Env','id_rsa','.ssh/config','.aws/x','private.pem','.npmrc','Secrets.json','a.key','.docker/config.json','.config/gcloud/application_default_credentials.json','.cargo/credentials.toml','.terraform.d/credentials.tfrc.json','prod.tfstate.backup','dev.tfvars','auth.json','．ｅｎｖ']) {
    for (const prefix of ['','a/','a/b/']) assert.equal(sensitive(prefix + frag), true)
  }
  for (const frag of ['id.ts','env.js','domain','a/b.txt','x/words.txt']) assert.equal(sensitive(frag), false)
  const c = await readHistory(bucket('a', 'file:///code/.ssh/config', [[4,'x']]))
  assert.ok(scope(c, '/code/.ssh/')[0].sensitive)
})
