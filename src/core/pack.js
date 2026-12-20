import { readdir, readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { fieldsSchema } from './fields.js'
import { GameDefinitionError, gameConfigSchema, loadGameDefinition } from './game/definition.js'

/** @typedef {import('./assembly.js').Module} Module */
/** @typedef {import('./assembly.js').ModuleInstance} ModuleInstance */

/**
 * 載入完成的劇本包。
 *
 * @typedef {object} Pack
 * @property {string} id
 * @property {string} name
 * @property {ModuleInstance[]} modules  依 pack.yaml 的順序排列，設定已經驗證過
 * @property {Record<string, import('./fields.js').FieldDef> | null} character  建角欄位（character.yaml），沒有就是 null
 * @property {import('./game/definition.js').GameDefinition | null} game  遊戲規則；沒有 game 區塊的劇本包是純聊天
 * @property {{ categories: { id: string, label: string, icon?: string }[] }} ui  介面用的資料
 * @property {(file: string) => Promise<string>} readText  讀取劇本包裡的文字檔
 * @property {(file: string) => Promise<unknown>} readYaml  讀取並解析 YAML
 * @property {(dir: string) => Promise<string[]>} listFiles  資料夾裡的檔名，不含子資料夾；資料夾不存在時是空陣列
 * @property {(file: string) => Promise<Buffer>} readBytes  讀取二進位檔（例如圖示）
 */

/** 劇本包有問題：不存在、格式錯誤，或想讀取包外的檔案。 */
export class PackError extends Error {}

// 只允許小寫英數字和連字號，避免 id 裡出現 ../ 這類路徑。
const PACK_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/

const packYamlSchema = z.object({
  name: z.string().min(1),
  character: z.string().optional(),
  game: gameConfigSchema.optional(),
  ui: z
    .object({
      categories: z
        .array(z.object({ id: z.string(), label: z.string(), icon: z.string().optional() }))
        .default([])
    })
    .default({ categories: [] }),
  modules: z
    .array(z.object({ id: z.string(), config: z.unknown().optional() }))
    .min(1)
})

/** 把 zod 的錯誤轉成「欄位路徑: 原因」的格式。 */
function formatIssues(error) {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
}

/**
 * 讀取 content/<id>/pack.yaml，並根據模組清單 registry 找到每個模組、驗證它的設定。
 * 錯誤訊息會寫出是哪個檔案、哪個欄位。
 *
 * @param {string} contentDir  放劇本包的目錄
 * @param {string} id  劇本包 id，也就是資料夾名稱
 * @param {Record<string, Module>} registry  pack.yaml 可以使用的模組
 * @returns {Promise<Pack>}
 */
export async function loadPack(contentDir, id, registry) {
  if (!PACK_ID_PATTERN.test(id)) throw new PackError(`Invalid pack id: ${id}`)
  const dir = join(contentDir, id)

  let raw
  try {
    raw = await readFile(join(dir, 'pack.yaml'), 'utf8')
  } catch {
    throw new PackError(`Pack not found: ${id}`)
  }

  let data
  try {
    data = parseYaml(raw)
  } catch (error) {
    throw new PackError(`${id}/pack.yaml: invalid YAML: ${error.message}`)
  }

  const parsed = packYamlSchema.safeParse(data)
  if (!parsed.success) {
    throw new PackError(`${id}/pack.yaml: ${formatIssues(parsed.error)}`)
  }

  const modules = parsed.data.modules.map((entry, index) => {
    const module = registry[entry.id]
    if (!module) {
      throw new PackError(`${id}/pack.yaml: modules.${index}.id: unknown module "${entry.id}"`)
    }
    const config = module.configSchema.safeParse(entry.config ?? {})
    if (!config.success) {
      throw new PackError(
        `${id}/pack.yaml: modules.${index}.config (${entry.id}): ${formatIssues(config.error)}`
      )
    }
    return { module, config: config.data }
  })

  /** 把劇本包內的相對路徑轉成絕對路徑，拒絕跑到劇本包外面的路徑。 */
  const inside = (file) => {
    const path = resolve(dir, file)
    const rel = relative(dir, path)
    if (rel.startsWith('..') || isAbsolute(rel)) {
      throw new PackError(`${id}: path escapes the pack: ${file}`)
    }
    return path
  }

  const readText = async (file) => readFile(inside(file), 'utf8')
  const readYaml = async (file) => {
    let text
    try {
      text = await readText(file)
    } catch {
      throw new PackError(`${id}/${file}: file not found`)
    }
    try {
      return parseYaml(text)
    } catch (error) {
      throw new PackError(`${id}/${file}: invalid YAML: ${error.message}`)
    }
  }
  const listFiles = async (sub) => {
    try {
      const entries = await readdir(inside(sub), { withFileTypes: true })
      return entries.filter((e) => e.isFile()).map((e) => e.name)
    } catch (error) {
      if (error instanceof PackError) throw error
      return []
    }
  }

  let character = null
  const characterFile = parsed.data.character ?? 'character.yaml'
  if (parsed.data.character || (await listFiles('.')).includes('character.yaml')) {
    const result = fieldsSchema.safeParse(await readYaml(characterFile))
    if (!result.success) throw new PackError(`${id}/${characterFile}: ${formatIssues(result.error)}`)
    character = result.data
  }

  const ui = parsed.data.ui
  let game = null
  if (parsed.data.game) {
    try {
      game = await loadGameDefinition(
        { packId: id, readYaml, readText, listFiles },
        parsed.data.game,
        ui.categories.length ? ui.categories.map((c) => c.id) : undefined,
        { character, peersEnabled: modules.some((m) => m.module.id === 'peers') }
      )
    } catch (error) {
      if (error instanceof GameDefinitionError) throw new PackError(error.message)
      throw error
    }
  }

  return {
    id,
    name: parsed.data.name,
    modules,
    character,
    game,
    ui,
    readText,
    readYaml,
    listFiles,
    readBytes: async (file) => readFile(inside(file))
  }
}

/**
 * 列出 contentDir 底下所有資料夾名稱合法的劇本包 id。
 *
 * @param {string} contentDir
 * @returns {Promise<string[]>}
 */
export async function listPackIds(contentDir) {
  const entries = await readdir(contentDir, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((e) => e.isDirectory() && PACK_ID_PATTERN.test(e.name))
    .map((e) => e.name)
    .sort()
}
