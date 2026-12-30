import { upperBound } from '../src/timeline.js'

const pad = n => String(n).padStart(2, '0')
export function hms(at, seconds = true) {
  const d = new Date(at)
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + (seconds ? ':' + pad(d.getSeconds()) : '')
}
export function day(at, year = true) {
  const d = new Date(at)
  return (year ? d.getFullYear() + '-' : '') + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}
export function stamp(at) {
  return day(at) + ' ' + hms(at) + '.' + String(new Date(at).getMilliseconds()).padStart(3,'0')
}
export function tick(at, accurate = false) {
  return accurate ? stamp(at).slice(11) : hms(at)
}

export function navigate(tl, fraction) {
  const { times } = tl
  const at = times[0] + fraction * (times.at(-1) - times[0])
  const next = upperBound(times, at)
  if (!next) return times[0]
  if (next === times.length || at - times[next-1] <= times[next] - at) return times[next-1]
  return times[next]
}

// Bins use actual elapsed time and save counts, including simultaneous saves.
let prior, columns, peak
export function clearPlot() { prior = columns = null }
export function plot(canvas, tl, slider) {
  const { times, weights, at } = tl
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio, 3)
  if (!w || !h) return
  const first = times[0], span = times.at(-1) - first
  const progress = span ? Math.max(0, Math.min(1, (at-first)/span)) : (at < first ? 0 : 1)
  slider.value = Math.round(progress * Number(slider.max))
  slider.setAttribute('aria-valuetext', stamp(at))
  const n = Math.max(1, Math.floor((w - 14) / (w < 600 ? 5 : 6)))
  if (prior !== times || columns.length !== n) {
    prior = times
    columns = new Uint32Array(n)
    peak = 0
    for (let i = 0; i < times.length; i++) {
      const k = span ? Math.min(n-1, Math.floor((times[i]-first)/span*n)) : n-1
      columns[k] += weights[i]
      peak = Math.max(peak, columns[k])
    }
  }
  if (canvas.width !== Math.round(w*dpr)) canvas.width = Math.round(w*dpr)
  if (canvas.height !== Math.round(h*dpr)) canvas.height = Math.round(h*dpr)
  const g = canvas.getContext('2d')
  const dark = document.documentElement.classList.contains('night')
  g.setTransform(dpr,0,0,dpr,0,0)
  g.clearRect(0,0,w,h)
  const bottom = h - 26, dx = (w-14) / n, x = 7 + progress * (w-14)
  const ticks = span ? Math.max(1, Math.floor(w / (span >= 86400000 ? 160 : 130))) : 1
  g.font = '12px "Segoe UI", system-ui, sans-serif'
  g.fillStyle = dark ? '#38465d' : '#e1e8f3'
  g.fillRect(7,bottom,w-14,1)
  for (let i=0; i<=ticks; i++) {
    if (!span && i === 0) continue
    const point = i/ticks, time = first + point*span, left = Math.round(7+point*(w-14))
    g.fillStyle = dark ? '#314051' : '#e7edf6'
    for (let top=12; top < bottom; top+=6) g.fillRect(left,top,1,3)
    g.fillStyle = dark ? '#b3c6df' : '#576c88'
    let label = span >= 86400000*365 ? day(time) : span >= 86400000 ? day(time,false) : hms(time,span < 3600000)
    if (span < 10000 && w > 450) label += '.' + String(new Date(time).getMilliseconds()).padStart(3,'0')
    if (span >= 86400000 && span < 8*86400000 && w > 410) label += ' ' + hms(time,false)
    g.textAlign = i === 0 ? 'left' : i === ticks ? 'right' : 'center'
    g.fillText(label, !i ? 1 : i===ticks ? w-1 : left,h-6)
  }
  const gradient = g.createLinearGradient(0,9,0,bottom)
  gradient.addColorStop(0,dark ? '#95c9ff' : '#165de9')
  gradient.addColorStop(1,dark ? '#377cf0' : '#75a9ff')
  for (let i=0; i<n; i++) {
    const left = 7 + i*dx
    const height = columns[i] ? 6 + (columns[i]/peak)**.72*(bottom-18) : 2
    g.fillStyle = columns[i] ? (left <= x && at >= first ? gradient : dark ? '#526680' : '#c2cede') : dark ? '#354960' : '#e3eaf4'
    g.beginPath()
    g.roundRect(left,bottom-height-1,Math.max(1,dx-1.8),height,1.6)
    g.fill()
  }
  g.fillStyle = dark ? '#8fbcff' : '#0c4bc9'
  g.fillRect(Math.round(x)-1,9,2,bottom-6)
  g.beginPath()
  g.moveTo(x-6,10)
  g.lineTo(x,16)
  g.lineTo(x+6,10)
  g.roundRect(x-6.5,1,13,10,3)
  g.fill()
  g.fillStyle = '#fff'
  g.fillRect(x-2,3,1.2,5)
  g.fillRect(x+1,3,1.2,5)
}
