const path = require('node:path')
const fs = require('node:fs')
const Database = require('better-sqlite3')
process.loadEnvFile &&
  ['.env.local', '.env'].filter((f) => fs.existsSync(f)).forEach((f) => process.loadEnvFile(f))
const from = path.resolve(process.env.RENT_DATA_DIR || 'data', 'rent.db')
const dir = path.join(require('node:os').homedir(), '.rent-dashboard', 'backups')
const to = path.join(dir, 'rent-' + Date.now() + '.db')
process.umask(0o077)
fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
async function backup() {
  const source = new Database(from, { readonly: true, fileMustExist: true })
  await source.backup(to)
  source.close()
  const db = new Database(to, { readonly: true })
  if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw Error('备份校验失败')
  db.close()
  console.log(to)
}
backup().catch((err) => {
  console.error(err.message)
  process.exitCode = 1
})
