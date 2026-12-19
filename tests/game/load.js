import { mkdtempSync } from 'node:fs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinModules } from '../../src/core/modules/index.js'
import { loadPack } from '../../src/core/pack.js'
import { QUEST_FILES } from '../helpers.js'

/** 載入 content/nccu-life。 */
export const loadNccu = () => loadPack('content', 'nccu-life', builtinModules)

/** 把 QUEST_FILES（可以覆寫部分檔案）寫到暫存目錄並載入。 */
export async function loadQuest(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rpl-quest-'))
  for (const [file, content] of Object.entries({ ...QUEST_FILES, ...overrides })) {
    if (content === null) continue
    mkdirSync(join(dir, 'quest', file, '..'), { recursive: true })
    writeFileSync(join(dir, 'quest', file), content)
  }
  return loadPack(dir, 'quest', builtinModules)
}
