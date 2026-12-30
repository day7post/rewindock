import { utf8 } from '../src/history.js'

const sources = {
  'src/search.ts': [
    "import type { Note } from './types'\n\n" +
    "export function search(notes: Note[], query: string) {\n" +
    "  return notes.filter(note =>\n" +
    "    note.title.includes(query)\n" +
    "  )\n}\n\n" +
    "export function recent(notes: Note[]) {\n" +
    "  return notes.slice(0, 8)\n}\n",
    "import type { Note } from './types'\n\n" +
    "export function search(notes: Note[], query: string) {\n" +
    "  const term = query.trim().toLowerCase()\n" +
    "  if (!term) return recent(notes)\n\n" +
    "  return notes.filter(note =>\n" +
    "    [note.title, note.body, ...note.tags].some(text =>\n" +
    "      text.toLowerCase().includes(term)\n" +
    "    )\n" +
    "  )\n}\n\n" +
    "export function recent(notes: Note[]) {\n" +
    "  return [...notes].sort((a, b) => b.updated - a.updated)\n" +
    "    .slice(0, 8)\n}\n"
  ],
  'src/notes.ts': [
    "import type { Note } from './types'\n\nexport const notes: Note[] = []\n",
    "import type { Note } from './types'\n\nexport const notes: Note[] = [{\n  title: 'A folded map',\n  body: 'Meet by the lighthouse at five.',\n  tags: ['walks'],\n  updated: 1759304250\n}]\n"
  ],
  'src/types.ts': [null, 'export type Note = {\n  title: string\n  body: string\n  tags: string[]\n  updated: number\n}\n'],
  'src/main.ts': [
    "import { notes } from './notes'\n\nconsole.log(notes)\n",
    "import { notes } from './notes'\nimport { search } from './search'\n\nconst q = document.querySelector('input')!\nconst list = document.querySelector('ul')!\n\nfunction render() {\n  list.replaceChildren(...search(notes, q.value).map(note => {\n    const item = document.createElement('li')\n    item.textContent = note.title\n    return item\n  }))\n}\n\nq.addEventListener('input', render)\nrender()\n"
  ],
  'src/theme.css': [
    "body { font: 16px sans-serif; }\n",
    "body {\n  max-width: 44rem;\n  margin: 4rem auto;\n  font: 18px/1.6 system-ui;\n  color: #1b354d;\n}\ninput { width: 100%; font: inherit; }\n"
  ],
  'tests/search.test.ts': [null, "import { search } from '../src/search'\nimport { notes } from '../src/notes'\n\nconsole.assert(search(notes, 'WALKS').length === 1)\nconsole.assert(search(notes, 'dock').length === 0)\n"],
  'index.html': ["<!doctype html>\n<title>Paperboat</title>\n", "<!doctype html>\n<title>Paperboat</title>\n<link rel=\"stylesheet\" href=\"/src/theme.css\">\n<h1>Paperboat</h1>\n<input type=\"search\" aria-label=\"Find notes\">\n<ul></ul>\n<script type=\"module\" src=\"/src/main.ts\"></script>\n"],
  'package.json': ['{\n  "name": "paperboat",\n  "private": true\n}\n'],
  'README.md': ['# Paperboat\n\nA tiny notebook for walks by the sea.\n', '# Paperboat\n\nA tiny notebook for walks by the sea.\n\n## Search\n\nFind a note by its title, tags or body. Clear the search to see your eight most recent notes.\n'],
  'docs/ideas.md': [null, '# Ideas\n\n- Fold long notes\n- Print a pocket map\n- Tag suggestions\n'],
  '.env.local': ['EXAMPLE_VALUE=demo-only\n']
}

// Build a small synthetic, explicitly labeled History directory in memory.
// It goes through the production index reader, preview and export pipeline.
export function example() {
  const root = '/studio/paperboat/'
  const files = [], current = new Map()
  const start = new Date(2026, 9, 14, 9, 0).getTime()
  const cutoff = start + 4 * 3600000 + 18 * 60000 + 24000
  const end = start + 6 * 3600000
  let seed = 102
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const make = (path, text) => {
    const data = utf8.encode(text)
    return { path, size: data.length, read: async () => data }
  }
  Object.entries(sources).forEach(([path, [before, after = before]], i) => {
    const folder = (65536 + i).toString(16) + '/'
    if (before !== null) current.set(path, make(path, before))
    const entries = []
    const save = (timestamp, content) => {
      const id = 'A' + String(entries.length).padStart(3,'0') + '.' + path.split('.').at(-1)
      entries.push({ id, timestamp })
      files.push(make(folder + id, content))
    }
    const times = new Set()
    for (let n = 0; n < 16 + (i % 7) * 4; n++) {
      const center = [0.06, 0.18, 0.22, 0.32, 0.49, 0.52, 0.65, 0.66, 0.84, 0.94][Math.floor(rand() * 10)]
      const time = center + (rand() + rand() + rand() - 1.5) * 0.09
      if (time > 0 && time < 1 && Math.abs(time - .718) > .007) times.add(start + Math.floor(time * (end - start)))
    }
    if (!i) { times.add(start); times.add(cutoff); times.add(end) }
    for (const time of [...times].sort((a,b) => a-b)) {
      const text = time <= cutoff ? after : before ?? after
      const earlier = time < cutoff - 5400000 && before !== null
      const inProgress = !i && !earlier && time < cutoff
      save(time, earlier ? before : inProgress ? text.replace(', note.body, ...note.tags', ', note.body').replace('if (!term) return recent(notes)', 'if (!term) return notes') : text)
    }
    files.push(make(folder + 'entries.json', JSON.stringify({ version: 1, resource: 'file://' + root + path, entries })))
  })
  return { files, current, root, cutoff }
}
