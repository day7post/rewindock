// Count the unique source files contributing to the browser, CLI and webview
// host. Count a shared input only once, and exclude tests and development tools.
// Run from either checkout with its locked dependencies installed.
import { build } from 'esbuild'
import { readFile, stat, readdir } from 'node:fs/promises'

const modules = new Set()
for (const [entry,platform,format] of [
  ['web/app.js','browser','iife'], ['src/cli.js','node','esm'], ['src/extension.js','node','cjs']
]) {
  const result = await build({ entryPoints:[entry], bundle:true, platform, format, write:false,
    external:['vscode'], target:'es2022', metafile:true })
  const output = Object.values(result.metafile.outputs)[0]
  for (const [path,value] of Object.entries(output.inputs)) if (value.bytesInOutput) modules.add(path)
}
for (const name of await readdir('web')) modules.add('web/'+name)
for (const name of await readdir('extension')) if (name.endsWith('.json')) modules.add('extension/'+name)
const summary = { count:0, sourceBytes:0, nonemptyLines:0, firstPartyBytes:0, firstPartyLines:0 }
for (const path of modules) {
  const data = await readFile(path)
  const lines = data.toString().split(/\r?\n/).filter(line => line.trim().length).length
  summary.count++
  summary.sourceBytes += data.length
  summary.nonemptyLines += lines
  if (!path.includes('node_modules/')) {
    summary.firstPartyBytes += data.length
    summary.firstPartyLines += lines
  }
}
for (const target of ['Rewindock.html','rewindock.mjs','extension/main.cjs']) {
  summary[target] = (await stat('dist/'+target)).size
}
console.log(JSON.stringify(summary,null,2))
