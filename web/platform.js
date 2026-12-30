const host = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null
export const embedded = !!host
const pending = new Map()
let id = 0
if (host) window.addEventListener('message', ({ data }) => {
  const p = pending.get(data?.id)
  if (!p) return
  pending.delete(data.id)
  if (data.error) p.reject(Error(data.error))
  else p.resolve(data.result)
})

function request(action, data) {
  return new Promise((resolve,reject) => {
    pending.set(++id, { resolve, reject })
    host.postMessage({ id, action, data })
  })
}

export function release(workspaceOnly = false) {
  if (host) return request('release',workspaceOnly)
}

function descriptor(file, path) {
  return { path, size: file.size, modified: file.lastModified,
    read: async () => new Uint8Array(await file.arrayBuffer()) }
}

export async function choose(action, names, accept) {
  if (embedded) {
    const result = await request(action, names)
    if (result) result.files = result.files.map(f => ({
      ...f, read: async () => new Uint8Array(await request('read', f.ref))
    }))
    if (result) return accept(result)
    return
  }
  const input = document.getElementById(action === 'compare' ? 'workspaceInput' : 'historyInput')
  // Some picker integrations send cancel before committing a directory.
  // Commit only a nonempty change event. Cancellation has no state to roll back.
  input.value = ''
  input.onchange = () => {
    const selected = [...input.files]
    input.value = ''
    if (!selected.length) return
    input.onchange = null
    const files = selected.map(file => {
      const rel = file.webkitRelativePath || file.name
      return descriptor(file, rel.slice(rel.indexOf('/') + 1))
    })
    accept({ files, name: selected[0].webkitRelativePath.split('/')[0] })
  }
  input.click()
}

export async function dropDirectory(dir) {
  const files = []
  async function read(entry, prefix) {
    const reader = entry.createReader()
    while (true) {
      const page = await new Promise((ok, fail) => reader.readEntries(ok, fail))
      if (!page.length) break // A single read can stop at 100 entries in Chromium.
      for (const child of page) {
        if (child.isDirectory && !prefix) await read(child, child.name + '/')
        if (child.isFile) {
          const f = await new Promise((ok, fail) => child.file(ok, fail))
          files.push(descriptor(f, prefix + child.name))
        }
      }
    }
  }
  await read(dir, '')
  return { files }
}

export async function save(data, name, type = 'application/zip') {
  if (host) return request('save', data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  return true
}
