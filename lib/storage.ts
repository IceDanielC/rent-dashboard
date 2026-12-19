import fs from 'node:fs'
import path from 'node:path'

export function dataFile(name: string) {
  const dir = path.resolve(process.env.RENT_DATA_DIR || path.join(process.cwd(), 'data'))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return path.join(dir, name)
}
