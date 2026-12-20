import { characterModule } from './character.js'
import { eventModule } from './event.js'
import { graphragModule } from './graphrag.js'
import { historyModule } from './history.js'
import { peersModule } from './peers.js'
import { systemModule } from './system.js'
import { timelineModule } from './timeline.js'
import { variablesModule } from './variables.js'

/**
 * pack.yaml 可以使用的所有內建模組，以模組 id 為鍵。
 * 新增模組時在這裡登記。
 *
 * @type {Record<string, import('../assembly.js').Module>}
 */
export const builtinModules = Object.fromEntries(
  [systemModule, characterModule, variablesModule, timelineModule, peersModule, eventModule, graphragModule, historyModule].map(
    (m) => [m.id, m]
  )
)
