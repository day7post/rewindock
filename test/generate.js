import { utf8 } from '../src/history.js'

export function random(seed) {
  let state = seed >>> 0
  return max => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) % max
  }
}

export function shuffle(items, rand) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rand(i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function file(path, content) {
  const data = typeof content === 'string' ? utf8.encode(content) : content
  return { path, size: data.length, async read() { return data } }
}

export function bucket(folder, resource, saves) {
  const entries = saves.map(([timestamp, _data, id], i) => ({ id: id ?? 'A' + (100 + i) + '.ts', timestamp }))
  return [
    file(folder + '/entries.json', JSON.stringify({ version: 1, resource, entries })),
    ...saves.flatMap(([, data], i) => data === null ? [] : [file(folder + '/' + entries[i].id, data)])
  ]
}

export function makeItem(name, data, at = Date.UTC(2025, 1)) {
  return { status: 'ready', name, entry: { at, file: file(name, data) } }
}
