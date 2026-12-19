import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

/** @typedef {import('./assembly.js').Module} Module */
/** @typedef {import('./assembly.js').ModuleInstance} ModuleInstance */

/**
 * 載入完成的劇本包。
 *
 * @typedef {object} Pack
 * @property {string} id
 * @property {string} name
 * @property {ModuleInstance[]} modules  依 pack.yaml 的順序排列，設定已經驗證過
 * @property {(file: string) => Promise<string>} readText  讀取劇本包裡的文字檔
 */

/** 劇本包有問題：不存在、格式錯誤，或想讀取包外的檔案。 */
export class PackError extends Error {}

// 只允許小寫英數字和連字號，避免 id 裡出現 ../ 這類路徑。
const PACK_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/

const packYamlSchema = z.object({
  name: z.string().min(1),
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

  return {
    id,
    name: parsed.data.name,
    modules,
    async readText(file) {
      const path = resolve(dir, file)
      const rel = relative(dir, path)
      if (rel.startsWith('..') || isAbsolute(rel)) {
        throw new PackError(`${id}: path escapes the pack: ${file}`)
      }
      return readFile(path, 'utf8')
    }
  }
}
