// Run the TypeScript tests with the same Node ABI as the deployed SQLite driver.
const ts = require('typescript')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')
process.env.RENT_DATA_DIR = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'rent-tests-'))
const dir = process.env.RENT_DATA_DIR
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
process.env.DASHBOARD_PASSWORD = 'offline-test'
delete process.env.DASHBOARD_ORIGIN
delete process.env.MIN_LEASE_PRICE
delete process.env.MAX_PRICE_CHANGE_PCT
delete process.env.AUTO_REPRICE
delete process.env.RENT_TASK_SECRET
global.fetch = async () => {
  throw Error('Tests may not contact the platform')
}
const resolve = Module._resolveFilename
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith('@/') ? path.resolve(name.slice(2)) : name, ...args)
}
require.extensions['.ts'] = (module, file) => {
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })
  module._compile(result.outputText, file)
}
