import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtemp, mkdir, writeFile, readFile, symlink } from 'node:fs/promises'
import { dropDirectory } from '../web/platform.js'
import { historyFiles, workspaceFiles, saveNew } from '../src/disk.js'
import { bytes } from '../src/history.js'
import { random } from './generate.js'

// Each fixture lives under ignored dist/. No access to an installed editor.
async function fixture() {
  await mkdir('dist',{recursive:true})
  return mkdtemp(join(process.cwd(),'dist','io-'))
}

test('dropped folders drain all directory-reader batches while ignoring deeper descendants', async () => {
  function dir(name,entries,width) {
    return {name,isDirectory:true,createReader() {
      let pos=0
      return {readEntries(cb) { cb(entries.slice(pos,pos+=width)) }}
    }}
  }
  const file = name => ({ isFile:true, name, file(cb){ cb({size:0, lastModified:0, name}) } })
  for (const width of [1,2,7,50,100,101,200]) {
    const children=Array.from({length:201},(_,i)=>dir('x'+i,[
      file('a'),file('b'),dir('nested',[file('never')],1)
    ],width))
    const {files}=await dropDirectory(dir('History',children,width))
    assert.deepEqual(files.map(f=>f.path),children.flatMap(e=>[e.name+'/a',e.name+'/b']))
  }
})

test('any post-scan size change fails closed and byte reads preserve empty inputs', async () => {
  const root = await fixture()
  const rand = random(65)
  await mkdir(join(root,'abc'))
  for (let n=0;n<40;n++) await writeFile(join(root,'abc',n+'.bin'),Buffer.alloc(n,11))
  const files = await historyFiles(root)
  assert.equal(files.length,40)
  for (const f of files) {
    const prev = await bytes(f)
    assert.equal(prev.length,f.size)
    const updated = Buffer.alloc(f.size+1+rand(100),22)
    await writeFile(join(root,f.path),updated)
    await assert.rejects(bytes(f),/changed/)
  }
})

test('no-overwrite output remains exclusive under concurrent writers, including zero-length targets', async () => {
  const root = await fixture()
  for (let i=0;i<20;i++) {
    const path = join(root,i+'.zip')
    const candidates = Array.from({length:8},(_,j)=>Buffer.alloc(i*23,j))
    const results = await Promise.allSettled(candidates.map(data=>saveNew(path,data)))
    const wins = results.filter(r=>r.status==='fulfilled')
    assert.equal(wins.length,1)
    assert.ok(results.every(r=>r.status==='fulfilled'||r.reason.code==='EEXIST'))
    assert.deepEqual(await readFile(path),candidates[results.indexOf(wins[0])])
  }
})

test('unsafe comparison names and linked parents never grant byte access', async () => {
  const root = await fixture()
  const outside = await fixture()
  const data = await historyFiles(root)
  assert.equal(data.length,0)
  for (const p of ['/outside','../x','x/../../a','D:/file','CON','inside\\file']) await assert.rejects(workspaceFiles(root,[p]),/path/)
  for (let i=0;i<8;i++) {
    await writeFile(join(outside,'x'+i),'outside')
    await symlink(outside,join(root,'link'+i),process.platform==='win32'?'junction':'dir')
    const [linked] = await workspaceFiles(root,['link'+i+'/x'+i])
    assert.ok(linked.blocked)
    assert.equal(linked.read,undefined)
  }
  assert.equal((await historyFiles(root)).length,0)
})
