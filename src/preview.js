import { diffArrays } from 'diff'
import { LIMIT } from './history.js'

export function preview(data) {
  if (data.length > LIMIT.preview) return { reason: 'long' }
  let text
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data) }
  catch { return { reason: 'binary' } }
  if (/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) return { reason: 'binary' }
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || []
  if (lines.length > 5000 || lines.some(line => line.length > 8192)) return { reason: 'long' }
  return { lines }
}

export function diff(before, after) {
  const changes = diffArrays(before, after, { maxEditLength: 800 })
  if (!changes) return [[-1, before], [1, after]]
  return changes.map(change => [change.added ? 1 : change.removed ? -1 : 0, change.value])
}
