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

// Bounded Myers diff. At edit distance d, slot j is the farthest x reached
// on diagonal 2*j-d. Within the budget the first complete path is shortest.
function insert(prev, j) {
  return j === 0 || (j < prev.length && prev[j-1] < prev[j])
}

export function diff(a, b) {
  const trace = []
  for (let d = 0; d <= Math.min(800, a.length + b.length); d++) {
    const prev = trace.at(-1), next = new Int32Array(d + 1)
    for (let j = 0; j <= d; j++) {
      let x = !d ? 0 : insert(prev,j) ? prev[j] : prev[j-1] + 1
      let y = x + d - 2*j
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++ }
      next[j] = x
      if (x === a.length && y === b.length) return backtrack(a,b,trace)
    }
    trace.push(next)
  }
  // Large rewrites: show a whole-file replacement without dropping a line.
  return [[-1,a],[1,b]]
}

function backtrack(a,b,trace) {
  let x = a.length, y = b.length
  const ops = []
  function emit(sign, line) {
    if (ops.at(-1)?.[0] !== sign) ops.push([sign,[]])
    ops.at(-1)[1].push(line)
  }
  for (let d = trace.length; d; d--) {
    const prev = trace[d-1], j = (x-y+d)/2
    const down = insert(prev,j)
    const from = prev[down ? j : j-1]
    while (x > from + (down ? 0 : 1)) { emit(0, a[--x]); y-- }
    if (down) emit(1, b[--y])
    else emit(-1, a[--x])
  }
  while (x) emit(0,a[--x])
  for (const [, lines] of ops) lines.reverse()
  return ops.reverse()
}
