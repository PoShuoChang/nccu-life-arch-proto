import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]
  )
}

describe('src/core 的依賴邊界', () => {
  it('不 import hono 或 vue', () => {
    const offenders = filesUnder('src/core')
      .filter((file) => file.endsWith('.js'))
      .filter((file) => /from\s+['"](hono|vue|@hono\/[^'"]+)(\/[^'"]*)?['"]/.test(readFileSync(file, 'utf8')))

    expect(offenders).toEqual([])
  })
})
