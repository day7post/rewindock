import { bytes, LIMIT, pool } from './history.js'
import { state } from './timeline.js'
import { preview } from './preview.js'

// Search literal text, newest save first per path. At most four files are read
// at a time. Keep only a line number, not the source text or the search term.
export async function findSaves(rows, term, { includePrivate = false, signal, progress = () => {} } = {}) {
  if (!term || /[\r\n]/.test(term)) throw Error('query')
  const hits = []
  let skipped = 0, checked = 0
  for (let offset = 0; offset < rows.length && hits.length < 100; offset += 4) {
    if (signal?.aborted) break
    const found = await pool(rows.slice(offset,offset+4), async row => {
      if (row.sensitive && !includePrivate) { skipped += row.entries.length; return }
      for (let i = row.entries.length-1; i >= 0 && !signal?.aborted; i--) {
        const { file, at } = row.entries[i]
        if (state(row,i) !== 'ready' || file.size > LIMIT.preview) { skipped++; continue }
        try {
          const { lines } = preview(await bytes(file,LIMIT.preview))
          if (!lines) { skipped++; continue }
          checked++
          const line = lines.findIndex(s => s.includes(term))
          if (line >= 0) return { name: row.name, at, line: line+1 }
        } catch { skipped++ }
      }
    })
    for (const result of found) if (result) hits.push(result)
    progress(Math.min(offset+4,rows.length),rows.length)
  }
  return { hits: hits.slice(0,100), checked, skipped, limited: hits.length >= 100 }
}
