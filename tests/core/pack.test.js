import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { loadPack, PackError } from '../../src/core/pack.js'

const registry = {
  greet: {
    id: 'greet',
    configSchema: z.object({ times: z.number().int().min(1).default(1) })
  },
  plain: { id: 'plain', configSchema: z.object({}) }
}

let contentDir

function writePack(id, files) {
  mkdirSync(join(contentDir, id), { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(contentDir, id, name), text)
  }
}

beforeEach(() => {
  contentDir = mkdtempSync(join(tmpdir(), 'rpl-pack-'))
})

describe('loadPack', () => {
  it('依 pack.yaml 的順序載入模組，並套用設定的預設值', async () => {
    writePack('demo', {
      'pack.yaml': 'name: 示範\nmodules:\n  - id: plain\n  - id: greet\n'
    })

    const pack = await loadPack(contentDir, 'demo', registry)

    expect(pack.id).toBe('demo')
    expect(pack.name).toBe('示範')
    expect(pack.modules.map((m) => m.module.id)).toEqual(['plain', 'greet'])
    expect(pack.modules[1].config).toEqual({ times: 1 })
  })

  it('讀得到劇本包裡的檔案', async () => {
    writePack('demo', { 'pack.yaml': 'name: D\nmodules:\n  - id: plain\n', 'system.md': '你好' })
    const pack = await loadPack(contentDir, 'demo', registry)
    expect(await pack.readText('system.md')).toBe('你好')
  })

  it('不認識的模組：錯誤訊息指出檔案和欄位', async () => {
    writePack('demo', { 'pack.yaml': 'name: D\nmodules:\n  - id: plain\n  - id: nope\n' })
    await expect(loadPack(contentDir, 'demo', registry)).rejects.toThrow(
      'demo/pack.yaml: modules.1.id: unknown module "nope"'
    )
  })

  it('模組設定不合法：錯誤訊息指出模組和欄位', async () => {
    writePack('demo', {
      'pack.yaml': 'name: D\nmodules:\n  - id: greet\n    config:\n      times: 0\n'
    })
    await expect(loadPack(contentDir, 'demo', registry)).rejects.toThrow(
      /^demo\/pack\.yaml: modules\.0\.config \(greet\): times: /
    )
  })

  it('pack.yaml 缺少必要欄位：錯誤訊息指出欄位', async () => {
    writePack('demo', { 'pack.yaml': 'modules:\n  - id: plain\n' })
    await expect(loadPack(contentDir, 'demo', registry)).rejects.toThrow(/^demo\/pack\.yaml: name: /)
  })

  it('劇本包不存在或 id 不合法時丟出 PackError', async () => {
    await expect(loadPack(contentDir, 'missing', registry)).rejects.toThrow(PackError)
    await expect(loadPack(contentDir, '../etc', registry)).rejects.toThrow(PackError)
  })

  it('不允許讀取劇本包以外的檔案', async () => {
    writePack('demo', { 'pack.yaml': 'name: D\nmodules:\n  - id: plain\n' })
    writeFileSync(join(contentDir, 'secret.txt'), 'secret')
    const pack = await loadPack(contentDir, 'demo', registry)
    await expect(pack.readText('../secret.txt')).rejects.toThrow(PackError)
  })
})
