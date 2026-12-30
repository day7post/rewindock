// This test will only run against a separate fixture project with a marker.
const vscode = require('vscode')
const { readFileSync, existsSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

exports.run = async () => {
  const folder = vscode.workspace.workspaceFolders[0].uri
  assert.equal(readFileSync(join(folder.fsPath, 'test-only.txt'), 'utf8').trim(), 'rewindock-isolated-test')
  const ext = vscode.extensions.getExtension('day7post.rewindock')
  assert.ok(ext)
  assert.equal(ext.isActive, false, 'activation must be explicit')
  assert.ok(ext.packageJSON.contributes.commands.some(c => c.command === 'rewindock.recover'))
  await vscode.commands.executeCommand('rewindock.recover', folder)
  assert.equal(ext.isActive,true)
  assert.ok((await vscode.commands.getCommands(true)).includes('rewindock.recover'))
  assert.ok(vscode.window.tabGroups.all.some(group => group.tabs.some(tab => tab.label === 'Rewindock')))
  console.log('Rewindock webview opened', ext.packageJSON.version)
  const signal = process.env.REWINDOCK_TEST_SIGNAL
  if (signal) {
    writeFileSync(signal + '.ready','ready', {flag:'wx'})
    for (let i = 0; i < 300 && !existsSync(signal+'.done'); i++) await delay(300)
  }
  await delay(1000)
}
