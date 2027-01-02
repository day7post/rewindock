// The directory listing grants access to bytes. JSON can only reference a sibling
// by its exact name. A resource URI is a label, never a path we open.
export const LIMIT = Object.freeze({
  listing: 4 * 1024 ** 2, entries: 1_000_000, payload: 128 * 1024 ** 2,
  archive: 512 * 1024 ** 2, files: 65_534, preview: 256 * 1024
})

export const utf8 = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const illegal = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffd/\\:*?"<>|]/u
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$) *(?:\.|$)/i

export function segment(name) {
  if (!name || name.length > 255) return false
  const s = name.normalize('NFKC')
  return !illegal.test(name) && !illegal.test(s) && !/[ .]$/.test(s) &&
    !reserved.test(s) && !/^\.(git|hg|svn)$/i.test(s) && utf8.encode(name).length <= 255
}

export function portable(path) {
  if (typeof path !== 'string' || path.length > 4096 || utf8.encode(path).length > 4096) return false
  const parts = path.split('/')
  return parts.length <= 128 && parts.every(segment)
}

export function sensitive(path) {
  return /(^|\/)(?:\.env(?:[.-].*)?|\.ssh|\.aws|\.gnupg|\.kube|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.docker\/config\.json|\.config\/gcloud|\.cargo\/credentials(?:\.toml)?|\.terraform\.d|\.terraformrc|auth\.json|id_(?:rsa|dsa|ed25519|ecdsa).*|credentials?(?:\..*)?|secrets?(?:\..*)?|.*\.(?:p12|pfx|pem|key|jks|kdbx|keystore|tfstate(?:\.backup)?|tfvars|tfplan))(?:\/|$)/i.test(path.normalize('NFKC'))
}

export function resource(uri) {
  if (typeof uri !== 'string' || uri.length > 16384) throw Error('uri')
  // URL would resolve dot segments and conflate originally different paths.
  const m = /^(file|vscode-remote):\/\/([^/?#\\]*)\/([^?#]+)$/u.exec(uri)
  if (!m) throw Error('uri')
  const [, scheme, host, raw] = m
  const authority = decodeURIComponent(host)
  if ((scheme !== 'file' && !authority) || /[/\\@?#\s\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(authority)) throw Error('uri')
  const parts = raw.split('/').map(decodeURIComponent)
  let root = authority ? scheme + '://' + authority + '/' : '/'
  if (!authority && /^[a-z]:$/i.test(parts[0])) root = parts.shift().toUpperCase() + '/'
  if (!parts.every(segment) || !portable(parts.join('/'))) throw Error('path')
  return { path: root + parts.join('/'), root }
}

// Detect case/normalization aliases and file-as-directory collisions, even when
// another name would sort between "a" and "a/b". Mark both sides of a conflict.
export function conflicts(paths) {
  const bad = new Set(), seen = new Map()
  for (const path of paths) {
    const key = path.normalize('NFKC').toUpperCase()
    if (seen.has(key)) bad.add(seen.get(key)).add(path)
    seen.set(key, path)
  }
  for (const [key, path] of seen) {
    for (let i = key.indexOf('/'); i > 0; i = key.indexOf('/', i + 1)) {
      const p = key.slice(0, i)
      if (seen.has(p)) bad.add(seen.get(p)).add(path)
    }
  }
  return bad
}

export async function pool(items, job, width = 8) {
  let next = 0
  const result = new Array(items.length)
  async function worker() {
    while (next < items.length) {
      const i = next++
      result[i] = await job(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker))
  return result
}

export async function bytes(file, limit = LIMIT.payload) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0) throw Error('missing')
  if (file.size > limit) throw Error('large')
  const data = await file.read()
  if (!(data instanceof Uint8Array) || data.length !== file.size) throw Error('changed')
  return data
}

export function validTime(at) {
  return Number.isSafeInteger(at) && at >= 0 && at <= 253402300799999
}

async function parse(bucket) {
  const meta = JSON.parse(decoder.decode(await bytes(bucket.get('entries.json'), LIMIT.listing)))
  if (meta?.version !== 1 || !Array.isArray(meta.entries) || !meta.entries.length) throw Error('schema')
  const { path, root } = resource(meta.resource)
  const ids = new Set()
  const entries = meta.entries.map(item => {
    const { id, timestamp: at } = item ?? {}
    if (typeof id !== 'string' || !segment(id) || /^entries\.json$/i.test(id) ||
        ids.has(id) || !validTime(at)) throw Error('schema')
    ids.add(id)
    return { at, id, file: bucket.get(id) }
  })
  return { path, root, entries, ids }
}

// One History directory or one of its immediate buckets. No recursive search
// for entries.json in a user's home or working tree.
export async function readHistory(files, progress = () => {}) {
  const buckets = new Map(), issues = new Map(), tracks = new Map(), fragments = []
  const note = (reason, n = 1) => { if (n) issues.set(reason, (issues.get(reason) || 0) + n) }
  for (const f of files) {
    const names = f.path.split('/')
    if (names.length > 2 || !names.every(segment)) { note('ignored'); continue }
    const dir = names.length === 2 ? names[0] : ''
    if (!buckets.has(dir)) buckets.set(dir, new Map())
    const bucket = buckets.get(dir)
    if (bucket.has(names.at(-1))) throw Error('duplicate')
    bucket.set(names.at(-1), f)
  }
  const all = [...buckets.values()]
  let done = 0, total = 0
  await pool(all, async bucket => {
    let ids
    try {
      if (!bucket.has('entries.json')) return
      let row
      try { row = await parse(bucket) }
      catch (err) {
        note(['large','path','uri','schema'].includes(err.message) ? err.message : 'unreadable')
        return
      }
      if ((total += row.entries.length) > LIMIT.entries) throw Error('limit')
      ids = row.ids
      for (const r of row.entries) if (!r.file) note('missing')
      if (!tracks.has(row.path)) tracks.set(row.path, { path: row.path, root: row.root, entries: [] })
      const target = tracks.get(row.path)
      for (const e of row.entries) target.entries.push(e)
    } finally {
      // A crash before the periodic metadata flush can leave only payloads.
      // Never infer a resource from the bucket hash or append to a known path.
      for (const [name, file] of bucket) {
        if (name === 'entries.json' || ids?.has(name)) continue
        if (/^(?:-?[\da-f]{1,8}\/)?[A-Za-z0-9]{4}(?:\.[^/]+)?$/i.test(file.path)) fragments.push(file)
        else note('ignored')
      }
      if (++done === all.length || done % 128 === 0) progress(done, all.length)
    }
  })
  const filesByPath = [...tracks.values()].sort((a, b) => a.path < b.path ? -1 : 1)
  const dirs = new Map()
  for (const track of filesByPath) {
    track.entries.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const { path, root } = track
    for (let i = root.length - 1; i >= 0; i = path.indexOf('/', i + 1)) {
      const dir = path.slice(0, i + 1)
      if (!dirs.has(dir)) dirs.set(dir, { dir, count: 0, latest: 0, direct: 0 })
      const d = dirs.get(dir)
      d.count++
      if (path.lastIndexOf('/') === i) d.direct++
      d.latest = Math.max(d.latest, track.entries.at(-1).at)
    }
  }
  const folders = [...dirs.values()].sort((a, b) => b.latest - a.latest || b.count - a.count || b.dir.length - a.dir.length)
  note('unlisted', fragments.length)
  return { tracks: filesByPath, folders, fragments, total, issues: Object.fromEntries(issues) }
}

export function fragmentCatalog({ fragments, issues }) {
  const dir = 'Unlinked/'
  const tracks = fragments.map(file => ({
    path: dir + file.path, root: dir,
    entries: [{ id: file.path, at: validTime(file.modified) ? file.modified : 0, file }]
  })).sort((a,b) => a.path < b.path ? -1 : 1)
  return { tracks, folders: [{ dir, count: tracks.length }], total: tracks.length, unlinked: true, issues }
}

export function scope(catalog, dir) {
  if (!dir.endsWith('/') || !catalog.folders.some(f => f.dir === dir)) throw Error('root')
  const rows = catalog.tracks.filter(f => f.path.startsWith(dir)).map(f => ({
    name: f.path.slice(dir.length), entries: f.entries, sensitive: !!catalog.unlinked || sensitive(f.path)
  }))
  const bad = conflicts(rows.map(r => r.name))
  for (const row of rows) row.conflict = bad.has(row.name)
  return rows
}
