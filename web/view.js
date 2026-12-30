import { t, zh } from './lang.js'
import { diff } from '../src/preview.js'
import { hms, day } from './plot.js'

export const el = id => document.getElementById(id)
export function node(tag, css, ...children) {
  const elem = document.createElement(tag)
  if (css) elem.className = css
  elem.append(...children)
  return elem
}
export function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('class','icon')
  svg.setAttribute('aria-hidden','true')
  const use = document.createElementNS(svg.namespaceURI,'use')
  use.setAttribute('href','#ico-' + key)
  svg.append(use)
  return svg
}
export function nameControl(control, title) {
  control.title = title
  control.setAttribute('aria-label',title)
}
export function localize() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  document.title = zh ? '回档 · Rewindock' : 'Rewindock · Local History'
  for (const elem of document.querySelectorAll('[data-t]')) elem.textContent = t(elem.dataset.t)
  for (const elem of document.querySelectorAll('[data-tip]')) nameControl(elem,t(elem.dataset.tip))
  for (const elem of document.querySelectorAll('[data-placeholder]')) {
    elem.placeholder = t(elem.dataset.placeholder)
    elem.setAttribute('aria-label',elem.placeholder)
  }
  el('editor').setAttribute('aria-label',t('source'))
  el('lang').textContent = zh ? 'EN' : '中文'
}
export function human(n) {
  const u = ['B','KiB','MiB','GiB']
  let i = 0
  while (n >= 1024 && i < 3) { n /= 1024; i++ }
  return (i && n < 100 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]
}
const dates = ['en-US','zh-CN'].map(lang => new Intl.DateTimeFormat(lang,{ year:'numeric', month:'short', day:'numeric' }))
export function dateLabel(at) { return dates[Number(zh)].format(at) }
export function stampShort(time, at) {
  return (day(time) === day(at) ? '' : day(time, false) + ' ') + hms(time)
}
const spec = new Map([['ts','TS'],['js','JS'],['css','#'],['json','{}'],['env','✳'],['html','<>'],['md','M↓']])
export function fileIcon(name) {
  let ext = name.split('.').at(-1).toLowerCase()
  if (ext === 'tsx' || ext === 'jsx') ext = ext.slice(0,2)
  if (name.includes('.env')) ext = 'env'
  return spec.has(ext) ? node('span','fileIcon ' + ext,spec.get(ext)) : icon('file')
}
let timer
export function toast(message) {
  const box = el('toast')
  box.textContent = message
  box.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => { box.hidden = true }, 3200)
}

export function message(text, ...actions) {
  return node('div','empty',node('p','',text),...actions)
}

// Token coloring is intentionally lexical, bounded, and never parses markup.
const token = /\/\/.*$|#[ \t].*$|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:export|import|type|let|var|from|return|as|const|function|if|then|for|while|in|def|class|await|async|true|false|public|new|interface|null|string|void|number)\b/g
const bidi = /[\u202a-\u202e\u2066-\u2069]/gu

function codeLine(text, color) {
  const result = node('span','codeText')
  const crlf = text.endsWith('\r\n')
  const clean = text.replace(/\r?\n$/,'').replace(bidi, s => '[U+' + s.charCodeAt(0).toString(16).toUpperCase() + ']')
  let end = 0
  if (color) for (const m of clean.matchAll(token)) {
    const kind = m[0].startsWith('//') || m[0][0] === '#' ? 'comment' : /^["']/.test(m[0]) ? 'str' : 'kw'
    result.append(clean.slice(end, m.index), node('span',kind,m[0]))
    end = m.index + m[0].length
  }
  result.append(clean.slice(end))
  if (!text.endsWith('\n')) result.append(node('span','lineEnd', '∎'))
  else if (crlf && !color) result.append(node('span','lineEnd','CRLF'))
  return result
}

export function showLines(after, before) {
  const ops = before ? diff(before,after) : [[0,after]]
  const code = el('code'), table = node('div','codeTable')
  let left = 1, right = 1, plus = 0, minus = 0
  for (const [mode,lines] of ops) {
    if (mode > 0) plus += lines.length
    if (mode < 0) minus += lines.length
    for (const text of lines) {
      const nums = node('span','nums')
      if (before) nums.append(node('span','', mode > 0 ? '' : String(left++)))
      nums.append(node('span','',mode < 0 ? '' : String(right++)))
      const sign = node('span','sign', mode ? mode > 0 ? '+' : '−' : ' ')
      table.append(node('div',mode ? mode > 0 ? 'codeRow ins' : 'codeRow del' : 'codeRow',
        nums, sign, codeLine(text, mode === 0 && lines.length <= 900)))
    }
  }
  if (plus || minus) el('stat').replaceChildren(node('span','added','+'+plus),node('span','removed','−'+minus))
  code.replaceChildren(table.childElementCount ? table : message(t('empty')))
  return before && !plus && !minus
}
