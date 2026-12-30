import * as vscode from 'vscode'
import { join, dirname, basename } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { historyFiles, workspaceFiles, saveNew } from './disk.js'
import { LIMIT, portable } from './history.js'

const label = (en,zh) => vscode.env.language.startsWith('zh') ? zh : en

async function defaultHistory(storage) {
  const user = dirname(dirname(storage.fsPath))
  const choices = [join(user, 'History')]
  if (basename(dirname(user)) === 'profiles') choices.push(join(dirname(dirname(user)), 'History'))
  for (const path of choices) {
    if ((await stat(path).catch(() => null))?.isDirectory()) return path
  }
}

async function choose(title) {
  const result = await vscode.window.showOpenDialog({
    canSelectFiles: false, canSelectFolders: true, canSelectMany: false, title
  })
  if (result?.[0].scheme === 'file') return result[0].fsPath
  if (result?.length) throw Error('directory')
}

export function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand('rewindock.recover', async target => {
    const panel = vscode.window.createWebviewPanel('rewindock', 'Rewindock', vscode.ViewColumn.Active, {
      enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true
    })
    const view = panel.webview
    const suggested = target?.scheme === 'file' ? target : vscode.workspace.workspaceFolders?.[0]?.uri
    const refs = new Map()
    let seq = 0

    function expose(files, group) {
      for (const [id, item] of refs) if (item.group === group || group === 'history') refs.delete(id)
      return files.map(({ path, size, read, blocked, modified }) => {
        const ref = ++seq
        if (read) refs.set(ref, { group, read })
        return { path, ref, size, blocked, modified }
      })
    }

    async function dispatch({ action, data }) {
      if (action === 'release') { expose([],data ? 'workspace' : 'history'); return }
      if (action === 'initial' || action === 'open') {
        const auto = action === 'initial' && await defaultHistory(context.globalStorageUri)
        const dir = auto || await choose(label('Select the editor’s User/History folder','选择编辑器的 User/History 目录'))
        if (!dir) return
        const files = expose(await historyFiles(dir), 'history')
        return { files, suggested: suggested?.scheme === 'file' ? suggested.fsPath : '' }
      }
      if (action === 'read') {
        const item = refs.get(data)
        if (!item) throw Error('changed')
        const buf = await item.read()
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      }
      if (action === 'compare') {
        if (!Array.isArray(data) || data.length > LIMIT.entries || !data.every(portable)) throw Error('invalid')
        const dir = await choose(label('Select the current project folder for comparison','选择要对比的现有项目目录'))
        if (!dir) return
        return { files: expose(await workspaceFiles(dir, data), 'workspace'), name: basename(dir) }
      }
      if (action === 'save') {
        if (!(data instanceof ArrayBuffer) || data.byteLength > LIMIT.archive + 1024 ** 3) throw Error('invalid')
        const dest = await vscode.window.showSaveDialog({ title: label('Save as a new ZIP','另存为新的 ZIP'), filters: { ZIP: ['zip'] } })
        if (!dest) return false
        if (dest.scheme !== 'file') throw Error('directory')
        await saveNew(dest.fsPath, new Uint8Array(data))
        return true
      }
      throw Error('invalid')
    }
    const listener = view.onDidReceiveMessage(async message => {
      if (!Number.isSafeInteger(message?.id)) return
      const id = message.id
      try { await view.postMessage({ id, result: await dispatch(message) }) }
      catch (e) { await view.postMessage({ id, error: e.code || e.message }).catch(() => {}) }
    })
    panel.onDidDispose(() => { refs.clear(); listener.dispose() })
    view.html = await readFile(join(context.extensionPath, 'app.html'), 'utf8')
  }))
}
