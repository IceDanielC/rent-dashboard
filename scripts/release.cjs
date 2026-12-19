const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const releases = path.join(root, '.releases')
const current = path.join(releases, 'current')
const config = path.join(root, 'scripts/ecosystem.config.js')
const name = 'rent-dashboard'
const marker = '.rent-release'
function managed(dir) {
  return (
    path.dirname(dir) === releases &&
    /^build\.[a-zA-Z0-9]+$/.test(path.basename(dir)) &&
    fs.lstatSync(dir).isDirectory() &&
    fs.existsSync(path.join(dir, marker))
  )
}
function activate(dir) {
  const link = path.join(releases, '.next-link-' + process.pid)
  fs.symlinkSync(dir, link, 'dir')
  fs.renameSync(link, current)
}
function clean(dir) {
  if (!managed(dir) || dir === fs.realpathSync.native(current, { encoding: 'utf8' })) return
  fs.rmSync(dir, { recursive: true })
}
function prune(keep, previous) {
  const live = fs.realpathSync(current)
  const protect = new Set([live, previous].filter(Boolean))
  const dirs = fs
    .readdirSync(releases)
    .map((n) => path.join(releases, n))
    .filter(managed)
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
  for (const dir of dirs) {
    if (protect.size < keep) protect.add(dir)
    if (!protect.has(dir)) clean(dir)
  }
}
function controlled(args) {
  execFileSync('pm2', args, { stdio: 'inherit' })
}
function processes() {
  execFileSync('pm2', ['ping'], { stdio: 'ignore' })
  const result = execFileSync('pm2', ['jlist'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  return JSON.parse(result)
    .filter((p) => p.name === name)
    .map((p) => p.pm2_env)
}
function reload() {
  controlled(['startOrReload', config, '--only', name, '--update-env'])
}
function verify(dir) {
  const id = fs.readFileSync(path.join(dir, '.next', 'BUILD_ID'), 'utf8').trim()
  execFileSync(process.execPath, [path.join(root, 'scripts/health.cjs'), process.env.PORT, id], {
    cwd: root,
    stdio: 'inherit',
  })
}
function publish(dir) {
  const keep = Number(process.env.RENT_KEEP_RELEASES || 3)
  if (!Number.isSafeInteger(keep) || keep < 2) throw Error('RENT_KEEP_RELEASES must be at least 2')
  if (!managed(dir)) throw Error('Unexpected build directory')
  const live = processes()
  let previous = fs.existsSync(current) ? fs.realpathSync(current) : null
  const legacy = live.some(
    (p) => p.pm_cwd !== current || p.pm_exec_path !== path.join(current, 'node_modules/next/dist/bin/next'),
  )
  if (legacy) {
    const prior = live[0].pm_cwd
    if (
      live.length !== 1 ||
      path.dirname(prior) !== releases ||
      !/^build\.[a-zA-Z0-9]+$/.test(path.basename(prior)) ||
      !fs.existsSync(path.join(prior, '.next/BUILD_ID')) ||
      live[0].pm_exec_path !== path.join(prior, 'node_modules/next/dist/bin/next')
    )
      throw Error(
        'Existing rent-dashboard was not launched from this release tree. Migrate it before deploying.',
      )
    previous = prior
  }
  activate(dir)
  try {
    // Only needed once for versions that registered a physical build path.
    if (legacy) controlled(['delete', name])
    reload()
    verify(dir)
  } catch (error) {
    if (previous) {
      activate(previous)
      reload()
      if (managed(previous)) verify(previous)
      console.error('Restored previous release', previous)
    } else {
      if (processes().length) controlled(['delete', name])
      fs.unlinkSync(current)
    }
    throw error
  }
  controlled(['save'])
  prune(keep, previous)
}
if (require.main === module) {
  const [action, dir] = process.argv.slice(2)
  if (action === 'publish') publish(dir)
  else if (action === 'discard' && managed(dir)) {
    if (!fs.existsSync(current)) fs.rmSync(dir, { recursive: true })
    else clean(dir)
  }
}
