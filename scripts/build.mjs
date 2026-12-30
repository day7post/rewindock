import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { build, transform } from 'esbuild'
import { symbols, icon } from '../web/icons.js'

const read = path => readFile(path, 'utf8')
const hash = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'"
const meta = JSON.parse(await read('package.json'))
const manifest = JSON.parse(await read('extension/package.json'))
if (meta.version !== manifest.version) throw Error('Version mismatch')
await mkdir('dist/extension',{ recursive:true })

async function bundle(entry, platform, format, extra = {}) {
  const result = await build({
    entryPoints: [entry], platform, format, bundle: true, minify: true,
    write: false, legalComments: 'none', charset: 'utf8', target: 'es2022',
    ...extra
  })
  return result.outputFiles[0].text.trim()
}
const script = await bundle('web/app.js','browser','iife')
if (/<\/script/i.test(script)) throw Error('Inline script terminator')
const raw = await read('web/style.css') + '\n' + await read('web/responsive.css')
const style = (await transform(raw, { loader:'css', minify:true, target:'chrome110', charset:'utf8' })).code.trim()
const csp = "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; connect-src 'none'; img-src data:; script-src " +
  hash(script) + '; style-src ' + hash(style) + ';'
const logo = (await read('web/mark.svg')).trim()
const parts = { SCRIPT:script, STYLE:style, LOGO:logo, ICON:Buffer.from(logo).toString('base64'), SYMBOLS:symbols, CSP:csp }
const html = (await read('web/shell.html')).replace(/<i data-icon="(\w+)"><\/i>/g, (_,name) => icon(name))
  .replace(/@@(\w+)@@/g,(_,key) => parts[key])
const cli = await bundle('src/cli.js','node','esm', { banner: {
  js: 'import {createRequire} from "node:module";const require = createRequire(import.meta.url);'
} })
const extension = await bundle('src/extension.js','node','cjs',{ external:['vscode'] })
for (const name of ['package.json','package.nls.json','package.nls.zh-cn.json','README.md']) {
  await copyFile('extension/'+name,'dist/extension/'+name)
}
await copyFile('LICENSE','dist/extension/LICENSE')
for (const [path,data] of Object.entries({
  'Rewindock.html':html, 'rewindock.mjs':cli+'\n',
  'extension/app.html':html,'extension/main.cjs':extension+'\n'
})) await writeFile('dist/'+path,data)
const sizes = Object.fromEntries(Object.entries({script,style,html,cli,extension}).map(([k,v]) => [k,Buffer.byteLength(v)]))
console.log(JSON.stringify(sizes))
