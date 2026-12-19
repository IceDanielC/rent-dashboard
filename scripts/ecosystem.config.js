const path = require('node:path')
// PM2 retains the original paths on reload. Keep the literal symlink in BOTH paths.
const current = path.resolve(__dirname, '../.releases/current')
module.exports = {
  apps: [
    {
      name: 'rent-dashboard',
      cwd: current,
      script: path.join(current, 'node_modules/next/dist/bin/next'),
      args: ['start', '-H', process.env.HOSTNAME_BIND, '-p', process.env.PORT],
      env: { NODE_ENV: 'production', RENT_DATA_DIR: process.env.RENT_DATA_DIR },
    },
  ],
}
