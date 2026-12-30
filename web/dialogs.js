import { el, node, icon, nameControl, toast, human } from './view.js'
import { stamp } from './plot.js'
import { t } from './lang.js'
import { findSaves } from '../src/search.js'
import { embedded, choose, save } from './platform.js'
import { receipt, parseInstant } from '../src/timeline.js'
import { validate, archive } from '../src/archive.js'

const modal = el('modal'), body = el('modalBody'), foot = el('modalFoot')
let scan
export function close() {
  scan?.abort()
  modal.close()
  body.replaceChildren()
  foot.replaceChildren()
}
el('dismiss').onclick = close
modal.oncancel = e => { e.preventDefault(); if (!el('dismiss').hidden) close() }
modal.onclick = event => {
  if (event.target !== modal || el('dismiss').hidden) return
  const r = modal.getBoundingClientRect()
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close()
}
export function dialog(title, items, actions = [], busy = false) {
  scan?.abort()
  el('modalTitle').textContent = title
  body.replaceChildren(...items)
  foot.replaceChildren(...actions)
  el('dismiss').hidden = busy
  if (!modal.open) modal.showModal()
  else (body.querySelector('input, button') || foot.querySelector('button') || el('dismiss')).focus()
}
export function failure(error) {
  const msg = error?.message
  const known = ['noHistoryHint','time','limit','duplicate','EEXIST','extension','directory','largeHint','copyError']
  const key = ['large','count'].includes(msg) ? 'largeHint' : known.includes(msg) ? msg : 'readFail'
  dialog(t(key === 'noHistoryHint' ? 'noHistory' : 'failed'), [node('p','',t(key))],
    [button('accent',t('dismiss'),close)])
}

export function safe(action) {
  return async (...args) => {
    try { return await action(...args) }
    catch (e) { failure(e) }
  }
}
export function button(css, text, action) {
  const b = node('button',css,text)
  b.onclick = safe(action)
  return b
}
export function busy(title) {
  const progress = node('progress')
  dialog(t(title), [progress], [], true)
  return (i, n) => { progress.max = n; progress.value = i }
}
export function guide(open, demo) {
  const items = [1,2,3].map(i => node('div','',node('strong','',t('guide'+i)),node('p','',t('guide'+i+'Body'))))
  items.push(node('p','notice',t('caveat')))
  dialog(t('help'), items, [button('plain', t('demoOpen'), demo),button('primary', t('open'), open)])
}
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    if (!modal.open) toast(t('copied'))
    return true
  } catch {
    if (!modal.open) toast(t('copyError'))
    return false
  }
}

export function openHistory(load) {
  const pick = () => choose('open',undefined,safe(load))
  if (embedded) return pick()
  const paths = node('div','paths')
  for (const [label,path] of [
    ['Windows','%APPDATA%\\Code\\User\\History'],
    ['macOS','~/Library/Application Support/Code/User/History'],
    ['Linux','~/.config/Code/User/History'],
    ['WSL / SSH','~/.vscode-server/data/User/History']
  ]) {
    const copy = button('plain square push',icon('copy'),async () => {
      const ok = await copyText(path)
      copy.replaceChildren(icon(ok ? 'check' : 'alert'))
      if (!ok) copy.title = t('copyError')
    })
    nameControl(copy, t('copyPath'))
    paths.append(node('div','line',node('div','',node('span','os',label),node('div','',node('code','',path))),copy))
  }
  dialog(t('loadTitle'),[node('p','',t('loadHint')),paths,node('p','small',t('variant')),node('p','small',t('drag'))],
    [button('',t('cancel'),close),button('accent',t('pickHistory'),pick)])
}

export function folders(info, active, use, fragments) {
  const query = node('input')
  query.type = 'search'
  query.placeholder = t('searchFolder')
  query.setAttribute('aria-label', query.placeholder)
  const list = node('div','chooseList')
  function draw(n = 60) {
    const search = query.value.toLowerCase()
    const matches = info.folders.filter(f => f.dir.toLowerCase().includes(search))
    list.replaceChildren()
    for (const f of matches.slice(0,n)) {
      const b = button('chooseItem' + (f.dir === active ? ' chosen' : ''), icon('folder'), () => use(f.dir))
      b.append(node('span','pathLabel',f.dir), node('span','tag push',t('filesN',f.count)))
      list.append(b)
    }
    if (!matches.length) list.append(messageLine(t('noFolder')))
    if (matches.length > n) list.append(button('chooseItem',t('showMore'),() => draw(n+100)))
  }
  draw()
  query.oninput = () => { draw(); list.scrollTop = 0 }
  query.onkeydown = e => { if (e.key === 'Enter') list.querySelector('button')?.click() }
  const extra = info.fragments.length ? [button('',t('fragments')+' ('+info.fragments.length+')',fragments)] : []
  dialog(t('folders'),[node('p','',t('folderHint')),query,list],extra)
  query.focus()
}
function messageLine(text) { return node('div','empty',text) }

export function warnings(info, openFragments) {
  const list = node('div','notes')
  for (const [key,number] of Object.entries(info.issues)) {
    const label = key === 'missing' ? 'issueMissing' : key === 'large' ? 'issueLarge' : key
    list.append(node('div','line', t(label), node('strong','push',String(number))))
  }
  dialog(t('warningTitle'),[node('p','',t('warningIntro')),list],
    info.fragments.length ? [button('accent',t('fragments'),openFragments)] : [])
}
export function compareDialog(name, attached, change) {
  const actions = [button('accent', t('chooseCompare'),()=>change(true))]
  if (attached) actions.unshift(button('plain',t('detach'),() => change(false)))
  dialog(t('compare'),[node('p','',t('noWorkspace', name))],actions)
}

export function searchDialog(session, jump) {
  const input = node('input'), check = node('input'), progress = node('progress')
  const result = node('div','chooseList'), status = node('span','small')
  input.placeholder = t('literal')
  input.autocomplete = 'off'
  input.spellcheck = false
  input.maxLength = 1024
  nameControl(input,t('literal'))
  check.type = 'checkbox'
  const start = button('accent',t('findGo'), async () => {
    if (start.disabled) return
    if (scan && !scan.signal.aborted) { scan.abort(); idle(); return }
    scan = new AbortController()
    const { signal } = scan
    start.textContent = t('stop')
    input.disabled = check.disabled = true
    status.textContent = ''
    progress.hidden = false
    result.hidden = true
    result.replaceChildren()
    const report = await findSaves(session.tl.rows,input.value,{
      includePrivate: check.checked, signal,
      progress(n,total) { progress.max = total; progress.value = n }
    })
    if (signal.aborted) return
    scan = undefined
    idle()
    const { hits, checked, skipped, limited } = report
    status.textContent = t('found',hits.length,checked,skipped) + (limited ? ' · '+t('searchLimit') : '')
    result.hidden = !hits.length
    for (const hit of hits) {
      const b = button('chooseItem',node('span','pathLabel',hit.name),() => { close(); jump(hit) })
      b.append(node('small','push',stamp(hit.at)+' · '+t('lineN',hit.line)))
      result.append(b)
    }
  })
  function idle() {
    input.disabled = check.disabled = false
    progress.hidden = true
    start.textContent = t('findGo')
    start.disabled = !input.value || (session.fragments && !check.checked)
  }
  input.oninput = check.onchange = () => {
    idle()
    result.hidden = true
    status.textContent = ''
  }
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) start.click() }
  result.hidden = true
  idle()
  dialog(t('findSaves'),[node('p','',t('searchHint')),input,node('label','check',check,t('searchPrivate')),progress,status,result],
    [button('',t('dismiss'),close),start])
  input.focus()
}

export function setTime(at, update) {
  const date = node('input'), utc = node('input'), label = node('label','check')
  date.type = 'datetime-local'
  date.step = '0.001'
  date.required = true
  date.setAttribute('aria-label',t('point'))
  utc.type = 'checkbox'
  label.append(utc,t('utc'))
  function fill(a) { date.value = utc.checked ? new Date(a).toISOString().slice(0,-1) : stamp(a).replace(' ','T') }
  fill(at)
  function read(useUTC) {
    const v = date.value
    const local = new Date(v)
    if (!v || Number.isNaN(+local)) throw Error('time')
    const normalized = (v.length === 16 ? v + ':00' : v).split('.')
    const precise = normalized[0] + '.' + (normalized[1] || '').padEnd(3,'0')
    if (useUTC) return parseInstant(precise + 'Z')
    if (precise === stamp(at).replace(' ','T')) return at
    if (stamp(+local).replace(' ','T') !== precise || +local < 0) throw Error('time')
    return +local
  }
  utc.onchange = () => {
    try { fill(read(!utc.checked)) }
    catch { fill(at) }
  }
  const apply = () => { const a = read(utc.checked); update(a); close() }
  date.onkeydown = safe(e => { if (e.key === 'Enter') apply() })
  dialog(t('pointHint'),[node('p','',t('dateNote')),date,label],[button('',t('cancel'),close),button('accent',t('apply'),apply)])
}

export function confirmExport(session, selected) {
  const size = validate(selected)
  const { tl } = session
  const root = tl.dir.split('/').at(-2)
  const base = (/^[\p{L}\p{N}._ -]{1,80}$/u.test(root) ? root : 'rewindock') + '-' + new Date(tl.at).toISOString().replace(/[-:]/g,'').slice(0,15) + 'Z'
  const list = node('div','summaryList')
  let offset = 0
  const more = button('plain textLink',t('showMore'),append)
  function append() {
    more.remove()
    for (const { name, entry, pinned } of selected.slice(offset,offset+150)) {
      list.append(node('div','line',node('span','',name),node('small','push',
        (pinned ? t('pin') + ' ' : '') + stamp(entry.at))))
    }
    offset += 150
    if (offset < selected.length) list.append(more)
  }
  append()
  const actions = [], items = [
    node('strong','',t('count',selected.length,human(size)) + ' · ' + stamp(tl.at)),
    node('p','',t('reviewHint')),list
  ]
  const omitted = tl.rows.length-selected.length
  if (omitted) items.push(node('p','small',t('omitted',omitted)))
  if (!embedded) actions.push(button('plain',t('manifest'),async () => {
    const report = receipt(selected,tl.at)
    if (session.fragments) report.timeSource = 'mtime, original path unknown'
    await save(JSON.stringify(report,null,2),base+'.json','application/json')
  }))
  const download = button('accent',t('download'),async () => {
    const mark = busy('packing')
    const result = await save(await archive(selected,mark),base+'.zip')
    close()
    if (result) toast(t(embedded ? 'savedZip' : 'requested',selected.length))
  })
  const count = selected.filter(i => i.sensitive).length
  if (count) {
    const check = node('input')
    check.type = 'checkbox'
    check.onchange = () => { download.disabled = !check.checked }
    items.push(node('label','check notice',check,t('privateConfirm',count)))
    download.disabled = true
  }
  actions.push(button('',t('cancel'),close),download)
  dialog(t('review'),items,actions)
}
