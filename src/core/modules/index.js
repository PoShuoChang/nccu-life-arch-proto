import { historyModule } from './history.js'
import { systemModule } from './system.js'

/**
 * pack.yaml 可以使用的所有內建模組，以模組 id 為鍵。
 * 新增模組時在這裡登記。
 *
 * @type {Record<string, import('../assembly.js').Module>}
 */
export const builtinModules = {
  [systemModule.id]: systemModule,
  [historyModule.id]: historyModule
}
