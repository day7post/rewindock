// Node adapters shared by the CLI and desktop extension. Never open the URI
// from entries.json. Even comparisons require a separately chosen directory.
import { constants as flags } from 'node:fs'
import { open, lstat, realpath, readdir, writeFile } from 'node:fs/promises'
import { join, resolve, extname } from 'node:path'
import { LIMIT, pool, portable, segment } from './history.js'

async function directory(path) {
  if (!(await lstat(path)).isDirectory()) throw Error('directory')
  return realpath(path)
}

async function descriptor(root, path) {
  const full = join(root, ...path.split('/'))
  const stat = await lstat(full, { bigint: true })
  if (!stat.isFile() || await realpath(full) !== full) throw Error('link')
  const same = s => s.isFile() && ['ino','dev','size','mtimeNs','ctimeNs'].every(k => stat[k] === s[k])
  return {
    path, size: Number(stat.size), modified: Number(stat.mtimeMs),
    async read() {
      if (stat.size > BigInt(LIMIT.payload) || await realpath(full) !== full) throw Error('changed')
      const h = await open(full, flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK)
      try {
        if (!same(await h.stat({ bigint: true }))) throw Error('changed')
        const data = Buffer.alloc(Number(stat.size))
        let pos = 0
        while (pos < data.length) {
          const { bytesRead } = await h.read(data, pos, data.length - pos, pos)
          if (!bytesRead) throw Error('changed')
          pos += bytesRead
        }
        if (!same(await h.stat({ bigint: true }))) throw Error('changed')
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      } finally { await h.close() }
    }
  }
}

export async function historyFiles(path) {
  const root = await directory(resolve(path))
  const list = await readdir(root, { withFileTypes: true })
  const single = list.some(e => e.isFile() && e.name === 'entries.json')
  const groups = single ? [''] : list.filter(e => e.isDirectory() && segment(e.name)).map(e => e.name)
  const names = (await pool(groups, async group => {
    const dir = join(root, group)
    if (await realpath(dir) !== dir) throw Error('link')
    const members = group ? await readdir(dir, { withFileTypes: true }) : list
    return members.filter(e => e.isFile() && segment(e.name)).map(e => group ? group + '/' + e.name : e.name)
  })).flat()
  return pool(names, name => descriptor(root, name), 20)
}

export async function workspaceFiles(path, names) {
  const root = await directory(resolve(path))
  const files = await pool(names, async name => {
    if (!portable(name)) throw Error('path')
    try { return await descriptor(root, name) }
    catch (err) {
      return err.code === 'ENOENT' ? null : { path: name, blocked: true }
    }
  })
  return files.filter(Boolean)
}

export async function saveNew(path, zip) {
  if (extname(path).toLowerCase() !== '.zip') throw Error('extension')
  await writeFile(path, zip, { flag: 'wx', mode: 0o600 })
}
