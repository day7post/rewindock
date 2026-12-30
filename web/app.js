import { readHistory, fragmentCatalog, pool, bytes, LIMIT } from '../src/history.js'
import { Timeline, state, pick, compare } from '../src/timeline.js'
import { preview } from '../src/preview.js'
import { example } from './example.js'
import { t, zh, switchLanguage } from './lang.js'
import { embedded, save, choose, dropDirectory } from './platform.js'
import { hms, stamp, plot, navigate } from './plot.js'
import { node, icon, fileIcon, el, toast, localize, human, dateLabel, stampShort, message, showLines, nameControl } from './view.js'
import { button, dialog, close, busy, safe, guide, copyText, openHistory, folders, warnings, compareDialog, setTime, confirmExport } from './dialogs.js'

let s, info, sample, readToken = 0, compareToken = 0, moving, copyValue
let mode = 'vsNow'
const pageSize = 100
const text = (id, value) => { el(id).textContent = value }
const on = (id, action) => { el(id).onclick = safe(action) }
const show = (id, yes) => { el(id).hidden = !yes }
const selected = () => s.items.filter(item => item.status === 'ready' && s.includes.has(item.name))
const projectName = () => s.fragments ? t('fragments') : s.tl.dir.split('/').at(-2) || '/'
const isDiff = i => i.delta === 'absent' || i.delta === 'changed'
const issueCount = () => Object.values(info.issues).reduce((a,b) => a+b, 0)

function reset() {
  clearTimeout(moving)
  readToken++
  compareToken++
  info = s = sample = copyValue = null
  for (const id of ['fileList','code','detail','revision','stat','fileTitle','summary','context','projectName']) el(id).replaceChildren()
  el('query').value = ''
  show('desk',false)
  show('welcome',true)
  close()
}

async function load(data, demo = null) {
  reset()
  const report = busy('reading')
  const catalog = await readHistory(data.files,report)
  if (!catalog.total && !catalog.fragments.length) throw Error('noHistoryHint')
  info = catalog
  sample = demo
  close()
  if (demo) return enter(demo.root)
  if (!info.total) return enter(null)
  const suggested = data.suggested?.replaceAll('\\','/').replace(/^([a-z]):/, (_, d) => d.toUpperCase() + ':').replace(/\/?$/,'/')
  if (suggested && info.folders.some(f => f.dir === suggested)) return enter(suggested)
  chooseRoot()
}

function chooseRoot() {
  if (!info?.total) return warnings(info,() => enter(null))
  folders(info,s?.tl.dir,dir => enter(dir),() => enter(null))
}
function enter(dir) {
  close()
  clearTimeout(moving)
  const fragments = !dir, folder = dir || 'Unlinked/'
  const tl = new Timeline(fragments ? fragmentCatalog(info) : info, folder)
  const demo = sample && dir === sample.root
  if (demo) tl.move(sample.cutoff)
  const names = tl.rows.filter(r => !r.sensitive).map(r => r.name)
  s = {
    tl, fragments, includes: new Set(names), pins: new Map(), revealed: new Set(), cache: new WeakMap(),
    current: demo ? sample.current : null, currentName: demo ? 'paperboat' : '',
    focus: demo ? 'src/search.ts' : names[0] ?? tl.rows[0].name,
    rows: new Map(tl.rows.map(r => [r.name,r])), page: 0, filter: 'all'
  }
  mode = s.current ? 'vsNow' : 'vsPrev'
  el('query').value = ''
  el('fileList').scrollTop = 0
  show('desk',true)
  show('welcome',false)
  header()
  update()
}

function header() {
  text('projectName', projectName())
  el('chooseRoot').title = s.tl.dir
  text('summary',t('summary',s.tl.rows.length,s.tl.weights.reduce((n,w) => n+w,0),s.fragments ? t('fragments') : s.tl.dir))
  el('summary').title = el('summary').textContent
  text('warningCount', t('notices',issueCount()))
  show('warnings',issueCount() > 0)
  show('demoMark',!!sample)
  show('unlinked',s.fragments)
  show('compare',!s.fragments)
  show('different',!!s.current)
  show('vsNow',!!s.current)
  show('vsPrev',!s.fragments)
  const filters = ['all','selected',...(s.current ? ['matches','absent','changed','same','unknown'] : []),'blocked','sensitive']
  if (!filters.includes(s.filter)) s.filter = 'all'
  el('filter').replaceChildren(...filters.map(key => new Option(t(key),key)))
  el('filter').value = s.filter
  timeHeader()
}
function timeHeader() {
  const {tl} = s
  text('date',dateLabel(tl.at))
  text('clock',hms(tl.at))
  el('instant').title = stamp(tl.at) + ' · ' + new Date(tl.at).toISOString()
  text('coverage',t('coverage',tl.ready,tl.rows.length))
  el('previous').disabled = tl.at <= tl.times[0]
  el('next').disabled = tl.cursor >= tl.times.length-1
  el('latest').disabled = tl.at === tl.times.at(-1)
  plot(el('chart'),tl,el('scrub'))
}

function update() {
  const rev = ++compareToken
  const { tl, pins, current, cache, revealed } = s
  s.items = tl.rows.map(row => pick(row,pins.get(row.name)))
  const work = []
  for (const item of s.items) {
    if (item.status !== 'ready' || !current || item.sensitive && !revealed.has(item.name)) continue
    const cached = cache.get(item.entry.file)
    if (cached) item.delta = cached
    else work.push(item)
  }
  el('different').disabled = !!work.length
  text('different',t(work.length ? 'checking' : 'selectDifferent'))
  renderList()
  renderFile()
  if (work.length) pool(work, async item => {
    if (rev !== compareToken) return
    const d = await compare(item,current.get(item.name))
    if (rev !== compareToken) return
    item.delta = d
    cache.set(item.entry.file,d)
  },3).then(() => {
    if (rev !== compareToken) return
    el('different').disabled = false
    text('different',t('selectDifferent'))
    const prior = s.focus
    renderList()
    if (prior !== s.focus) renderFile()
  })
}

function filtered(item, query) {
  if (query && !item.name.toLowerCase().includes(query)) return false
  switch (s.filter) {
    case 'all': return true
    case 'blocked': return item.status !== 'ready'
    case 'matches': return isDiff(item)
    case 'sensitive': return item.sensitive
    case 'selected': return item.status === 'ready' && s.includes.has(item.name)
    default: return item.delta === s.filter
  }
}

function renderList() {
  const query = el('query').value.trim().toLowerCase()
  s.matches = s.items.filter(item => filtered(item,query))
  const list = el('fileList')
  const max = Math.max(0,Math.ceil(s.matches.length/pageSize)-1)
  s.page = Math.min(max,s.page)
  const visible = s.matches.slice(s.page * pageSize, (s.page+1) * pageSize)
  if (!visible.some(i => i.name === s.focus)) s.focus = visible[0]?.name
  if (!visible.length) list.replaceChildren(message(t('noRows')))
  else list.replaceChildren(...visible.map(fileRow))
  show('pages',max > 0)
  text('pageCount',(s.page+1)+' / '+(max+1))
  el('pagePrev').disabled = !s.page
  el('pageNext').disabled = s.page === max
  refreshSelection()
}

function refreshSelection() {
  const items = selected()
  const available = s.matches.filter(i => !i.sensitive && i.status === 'ready')
  const n = available.filter(i => s.includes.has(i.name)).length
  const all = el('all')
  all.disabled = available.length === 0
  all.checked = n > 0 && n === available.length
  all.indeterminate = n > 0 && n < available.length
  text('selectCount', t('count', items.length, human(items.reduce((sum,i) => sum+i.entry.file.size,0))))
  el('export').disabled = !items.length
  text('exportCount', items.length)
  text('context', s.current ? t('currentFolder',s.currentName) + ' · ' + t('localNote') : t('localNote'))
}

function fileRow(item) {
  const checked = node('input')
  checked.type = 'checkbox'
  checked.disabled = item.status !== 'ready'
  checked.checked = !checked.disabled && s.includes.has(item.name)
  checked.setAttribute('aria-label',item.name)
  checked.onchange = () => {
    if (checked.checked) s.includes.add(item.name)
    else s.includes.delete(item.name)
    if (s.filter === 'selected') { renderList(); renderFile() }
    else refreshSelection()
  }
  const path = node('bdi','')
  const slash = item.name.lastIndexOf('/')+1
  if (slash) path.append(node('span','segment',item.name.slice(0,slash)))
  path.append(item.name.slice(slash))
  const row = node('div','file line' + (item.name === s.focus ? ' active' : ''))
  const buttonEl = button('plain fileButton', fileIcon(item.name),() => {
    s.focus = item.name
    for (const el of row.parentElement.children) el.classList.toggle('active',el === row)
    renderFile()
    if (matchMedia('(max-width:795px)').matches) el('editor').scrollIntoView({block:'nearest'})
  })
  buttonEl.title = item.name
  buttonEl.append(node('span','rowName',path))
  if (item.pinned) buttonEl.append(icon('pin'))
  if (item.sensitive) buttonEl.append(icon('lock'))
  const key = item.delta || item.status
  buttonEl.append(node('span','tag ' + key, key === 'ready' && !item.sensitive ? t('revs',s.rows.get(item.name).entries.length) : t(key === 'ready' ? 'sensitive' : key)))
  row.append(checked,buttonEl)
  return row
}

function revisions(row,item) {
  const select = el('revision')
  select.replaceChildren(new Option(t('auto'),''))
  for (let i = row.index; i >= 0; i--) {
    const status = state(row,i)
    const label = stamp(row.entries[i].at) + (status === 'ready' ? '' : ' · '+t(status))
    const opt = new Option(label, String(i))
    opt.disabled = status !== 'ready'
    select.append(opt)
  }
  select.value = item.pinned ? String(item.index) : ''
  select.disabled = row.index < 1
  select.parentElement.classList.toggle('pinned',item.pinned)
  text('revisionLabel', (item.pinned ? t('pin')+' · ' : '') +
    (item.entry ? stampShort(item.entry.at,s.tl.at) : t('later')))
  select.title = t('revision') + (item.entry ? ' · '+stamp(item.entry.at) : '')
}

function renderFile() {
  const version = ++readToken, code = el('code')
  copyValue = null
  el('copy').disabled = true
  el('stat').replaceChildren()
  el('detail').replaceChildren()
  code.replaceChildren()
  code.scrollTo(0,0)
  const row = s.rows.get(s.focus)
  show('noFile',!row)
  show('focusView',!!row)
  if (!row) { text('noFile',t('noChoice')); return }
  const item = pick(row,s.pins.get(row.name))
  el('docIcon').replaceChildren(fileIcon(row.name))
  text('fileTitle',row.name)
  el('fileTitle').title = row.name
  revisions(row,item)
  const active = mode === 'vsNow' && !s.current || mode === 'vsPrev' && item.index <= 0 ? 'source' : mode
  el('vsPrev').disabled = item.index <= 0
  for (const key of ['vsNow','vsPrev','source']) el(key).setAttribute('aria-pressed',key === active)
  const note = (msg, ...buttons) => code.replaceChildren(message(t(msg),...buttons))
  if (item.status !== 'ready') { note(item.status+'Hint'); return }
  if (item.sensitive && !s.revealed.has(item.name)) {
    note(s.fragments ? 'unlinkedNote' : 'locked',button('',t('reveal'),() => { s.revealed.add(item.name); update() }))
    return
  }
  const info = t('versionLine',stamp(item.entry.at).slice(0,19), item.index+1, row.entries.length)
  const detail = el('detail')
  detail.append(node('span','', info), node('span','', human(item.entry.file.size)))
  const base = active === 'vsNow' ? s.current.get(item.name) : row.entries[item.index-1]?.file
  if (active === 'vsPrev' && state(row,item.index-1) !== 'ready') { note('priorBlocked'); return }
  async function showPreview() {
    if (item.entry.file.size > LIMIT.preview) return note('long')
    const data = await bytes(item.entry.file,LIMIT.preview)
    if (version !== readToken) return
    const right = preview(data)
    if (right.reason) return note(right.reason)
    let before
    if (active !== 'source') {
      if (base?.blocked) return note('readFail')
      if (base && base.size > LIMIT.preview) return note('long')
      const left = base ? preview(await bytes(base,LIMIT.preview)) : {lines:[]}
      if (version !== readToken) return
      if (left.reason) return note(left.reason)
      before = left.lines
    }
    copyValue = right.lines.join('')
    el('copy').disabled = false
    const match = showLines(right.lines,before)
    if (active !== 'source') {
      const key = active === 'vsNow' && !base ? 'absent' : match ? 'exact' : active === 'vsNow' ? 'vsLabel' : 'priorLabel'
      detail.replaceChildren(node('span','', t(key)),node('span','', info))
    }
  }
  showPreview().catch(() => { if (version === readToken) note('readFail') })
}

function move(at, continuous = false) {
  clearTimeout(moving)
  const {tl,pins,rows} = s
  tl.move(at)
  let dropped = 0
  for (const [name,i] of pins) if (rows.get(name).index < i) { pins.delete(name); dropped++ }
  if (dropped) toast(t('pinRemoved',dropped))
  timeHeader()
  readToken++
  compareToken++
  el('export').disabled = true
  el('different').disabled = true
  el('copy').disabled = true
  if (continuous) moving = setTimeout(update,75)
  else update()
}

function step(dir) {
  const {cursor,at,times} = s.tl
  const index = dir < 0 && times[cursor] < at ? cursor : cursor + dir
  if (times[index] !== undefined) move(times[index])
}

async function attach(pickFolder) {
  const current = s
  const result = pickFolder && await choose('compare',s.tl.rows.map(r => r.name))
  if (s !== current || (pickFolder && !result)) return false
  s.current = result ? new Map(result.files.map(f => [f.path,f])) : null
  s.currentName = result ? result.name : ''
  s.cache = new WeakMap()
  mode = result ? 'vsNow' : 'vsPrev'
  header()
  update()
  return true
}
function filter(page = 0) {
  s.page = page
  el('fileList').scrollTop = 0
  renderList()
  renderFile()
}
function loadDemo() {
  const demo = example()
  return load(demo,demo)
}
const open = () => openHistory(load)
on('open',open)
on('start',open)
on('showDemo',loadDemo)
on('help',() => guide(open,loadDemo))
on('home',() => s ? chooseRoot() : guide(open,loadDemo))
on('lang',() => {
  switchLanguage()
  localize()
  if (s) { header(); update() }
})
on('clear',() => dialog(t('clearAsk'),[node('p','',t('clearHint'))],
  [button('',t('cancel'),close),button('primary',t('clear'),reset)]))
on('chooseRoot',chooseRoot)
on('warnings',() => warnings(info,() => enter(null)))
on('compare',() => compareDialog(projectName(),!!s.current,attach))
on('export',() => confirmExport(s,selected()))
on('instant',() => setTime(s.tl.at,move))
on('previous',()=>step(-1))
on('next',()=>step(1))
on('latest',()=>move(s.tl.times.at(-1)))
on('pagePrev',()=>filter(s.page-1))
on('pageNext',()=>filter(s.page+1))
on('different',() => {
  s.includes = new Set(s.items.filter(i => !i.sensitive && isDiff(i)).map(i => i.name))
  renderList()
  renderFile()
})
el('all').onchange = e => {
  for (const i of s.matches) if (!i.sensitive && i.status === 'ready') {
    if (e.target.checked) s.includes.add(i.name)
    else s.includes.delete(i.name)
  }
  renderList()
  renderFile()
}
el('query').oninput = () => filter()
el('filter').onchange = e => { s.filter = e.target.value; filter() }
el('revision').onchange = e => {
  const i = e.target.value
  if (i === '' || +i === s.rows.get(s.focus).index) s.pins.delete(s.focus)
  else s.pins.set(s.focus,+i)
  update()
}
for (const tab of ['vsNow','vsPrev','source']) on(tab,() => { mode = tab; renderFile() })
on('copy',() => copyValue !== null && copyText(copyValue))
on('wrap',() => el('wrap').setAttribute('aria-pressed',el('code').classList.toggle('wrap')))
const scrub = el('scrub')
scrub.oninput = () => move(navigate(s.tl,Number(scrub.value)/Number(scrub.max)),true)
scrub.onchange = () => move(s.tl.at)
scrub.onkeydown = event => {
  const key = event.key
  if (['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End'].includes(key)) {
    event.preventDefault()
    if (key === 'Home' || key === 'End') move(s.tl.times.at(key === 'Home' ? 0 : -1))
    else step(key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 1)
  }
}
new ResizeObserver(() => { if (s) plot(el('chart'),s.tl,scrub) }).observe(el('wave'))
if (!embedded) {
  document.ondragover = e => {
    e.preventDefault()
    if (!el('modal').open && e.dataTransfer.types.includes('Files')) show('drop',true)
  }
  document.ondragleave = e => { if (!e.relatedTarget) show('drop',false) }
  document.ondrop = safe(async e => {
    e.preventDefault()
    show('drop',false)
    if (el('modal').open) return
    const dir = e.dataTransfer.items[0]?.webkitGetAsEntry?.()
    if (!dir?.isDirectory || e.dataTransfer.items.length !== 1) return toast(t('drop'))
    busy('reading')
    await load(await dropDirectory(dir))
  })
}
localize()
safe(async () => {
  if (!embedded) return loadDemo()
  show('welcome',true)
  const first = await choose('initial')
  if (first) await load(first)
})()
