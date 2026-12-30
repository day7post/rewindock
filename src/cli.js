#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readHistory, fragmentCatalog } from './history.js'
import { Timeline, pick, comparison, parseInstant, receipt } from './timeline.js'
import { archive } from './archive.js'
import { historyFiles, workspaceFiles, saveNew } from './disk.js'

const help = 'Rewindock · VS Code Local History recovery\n' +
  '  node rewindock.mjs --history DIR [--json]\n' +
  '  node rewindock.mjs --history DIR --root ORIGINAL_FOLDER [options]\n\n' +
  'Omit --root to list folders. Omit --out for a read-only preview.\n' +
  '  --at 2026-03-04T15:08:00.000Z    latest save per file at or before this time\n' +
  '  --compare DIR                     compare against a separately selected folder\n' +
  '  --only different|changed|missing  filter against --compare (different includes missing)\n' +
  '  --include-sensitive               opt known secret filenames into the recovery\n' +
  '  --fragments                       recover unlinked blobs under neutral names only (mtime)\n' +
  '  --out NEW.zip                     create a ZIP exclusively, never replace a file\n' +
  '  --json                            machine-readable output (may list local paths)\n' +
  'Exit codes: 0 success, 1 invalid input or I/O error, 2 no eligible files, 3 incomplete history.'

const string = { type: 'string' }, flag = { type: 'boolean' }
const errors = {
  root: 'Use a folder listed by --history. Directory matching is exact.',
  time: 'Use an ISO timestamp with seconds and Z or a UTC offset.',
  extension: '--out must end in .zip.', EEXIST: 'The destination exists. Choose a new .zip file.',
  ENOENT: 'A requested input or destination directory is missing.',
  directory: 'Choose a real directory, not a symbolic link.',
  large: 'The selection is too large. Choose a smaller folder.',
  count: 'Select between 1 and 65,534 files.', link: 'An input points through a link.',
  changed: 'A file changed or became unreadable. Scan a stable copy again.',
  usage: 'Invalid options. Use --help for examples.'
}

export async function run(args) {
  const { values: v } = parseArgs({ args, options: {
    help: { type: 'boolean', short: 'h' }, history: string, root: string, at: string, compare: string,
    only: string, out: string, json: flag, fragments: flag, 'include-sensitive': flag
  } })
  if (v.help || !args.length) { console.log(help); return 0 }
  if (v.fragments && (v.root || v.compare || v.only)) throw Error('usage')
  if (v.fragments) v.root = 'Unlinked/'
  if (!v.history || (!v.root && (v.out || v.at || v.compare || v.only)) ||
      (v.only !== undefined && (!v.compare || !['different','changed','missing'].includes(v.only)))) throw Error('usage')
  const info = await readHistory(await historyFiles(v.history))
  const catalog = v.fragments ? fragmentCatalog(info) : info
  if (v.fragments && !info.fragments.length) {
    console.log(v.json ? JSON.stringify({ files: [], written: false }) : 'No unlinked fragments found.')
    return 2
  }
  const warnings = catalog.issues
  const incomplete = Object.keys(warnings).length > 0
  if (!v.root) {
    if (v.json) console.log(JSON.stringify({ folders: catalog.folders, warnings }))
    else {
      for (const f of catalog.folders) console.log(f.count + '\t' + f.dir)
      if (incomplete) console.error('History warnings', warnings)
      if (!catalog.folders.length) console.error('No supported entries. Choose Code/User/History or a single history bucket.')
    }
    return catalog.folders.length ? incomplete ? 3 : 0 : 2
  }
  const dir = v.root.replaceAll('\\','/').replace(/\/?$/, '/').replace(/^([a-z]):/, (_, d) => d.toUpperCase() + ':')
  const tl = new Timeline(catalog, dir)
  if (v.at !== undefined) tl.move(parseInstant(v.at))
  const items = tl.rows.map(row => pick(row))
  const optIn = v.fragments || v['include-sensitive']
  const allowed = items.filter(i => i.status === 'ready' && (!i.sensitive || optIn))
  const excluded = items.filter(i => i.status !== 'ready' || (i.sensitive && !optIn))
    .map(i => ({ path: i.name, reason: i.status === 'ready' ? 'sensitive' : i.status }))
  const diff = {}
  let selected = allowed
  if (v.compare) {
    const current = await workspaceFiles(v.compare, allowed.map(i => i.name))
    const states = await comparison(allowed, new Map(current.map(f => [f.path, f])))
    selected = allowed.filter((item, i) => {
      const s = states[i]
      diff[s] = (diff[s] || 0) + 1
      return !v.only || (v.only === 'missing' ? s === 'absent' :
        v.only === 'different' ? s === 'changed' || s === 'absent' : s === 'changed')
    })
  }
  const written = Boolean(v.out && selected.length)
  if (written) await saveNew(v.out, await archive(selected))
  const report = receipt(selected, tl.at)
  if (v.fragments) {
    report.timeSource = 'mtime, original path unknown'
    if (!v.json) console.error('Unlinked fragments. Times are storage mtimes and original paths are unknown.')
  }
  if (v.json) console.log(JSON.stringify({ ...report, written, diff, excluded, warnings }))
  else {
    for (const f of report.files) console.log(f.saved + '\t' + f.path)
    for (const e of excluded) console.error('Skipped', e.reason, e.path)
    if (incomplete) console.error('History warnings', warnings)
    if (v.compare) console.log('Compared', diff)
    console.log(written ? 'Archived' : 'Preview', selected.length, 'files at', report.cutoff)
  }
  if (!selected.length) return 2
  return incomplete || diff.unknown || excluded.some(e => !['later','sensitive'].includes(e.reason)) ? 3 : 0
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).then(code => { process.exitCode = code }).catch(e => {
    console.error('Rewindock:', errors[e.code] || errors[e.message] || (e.code?.startsWith('ERR_PARSE_ARGS') ? errors.usage : 'Cannot complete the operation. Check permissions and input files.'))
    process.exitCode = 1
  })
}
