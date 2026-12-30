// Run only in a dedicated empty VS Code --user-data-dir with a disposable project.
const vscode = require('vscode')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync, existsSync } = require('node:fs')
const { join, dirname } = require('node:path')
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

exports.run = async () => {
  const folder = vscode.workspace.workspaceFolders[0].uri
  const marker = vscode.Uri.joinPath(folder, 'test-only.txt')
  assert.equal(readFileSync(marker.fsPath, 'utf8').trim(), 'rewindock-isolated-test')
  assert.equal(vscode.workspace.getConfiguration('workbench.localHistory').get('mergeWindow'), 0)
  await pause(2000)
  for (const name of ['index.js', 'src/中文 #1.md', 'settings.json', 'empty.txt']) {
    const uri = vscode.Uri.joinPath(folder, name)
    const doc = await vscode.workspace.openTextDocument(uri)
    const editor = await vscode.window.showTextDocument(doc)
    for (let n = 1; n <= 3; n++) {
      const text = name === 'empty.txt' && n === 3 ? '' : 'saved-' + n + '-' + name + ' 🪁'
      const end = doc.positionAt(doc.getText().length)
      assert.ok(await editor.edit(change => change.replace(new vscode.Range(new vscode.Position(0,0), end), text)))
      assert.ok(await doc.save())
      await pause(260)
    }
  }
  // A VS Code test host can exit before Local History's five-minute index flush.
  const history = join(dirname(folder.fsPath), 'profile', 'User', 'History')
  for (let i = 0; i < 340; i++) {
    await pause(1000)
    if (existsSync(history) && readdirSync(history).filter(d => existsSync(join(history, d, 'entries.json'))).length === 4) break
  }
  assert.equal(readdirSync(history).filter(d => existsSync(join(history, d, 'entries.json'))).length, 4)
  console.log('Captured editor saves in disposable profile')
}
