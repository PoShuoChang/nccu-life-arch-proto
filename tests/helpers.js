import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/server/app.js'
import { openStore } from '../src/server/store.js'

/**
 * 假的 provider：script(messages, signal) 是一個 async generator，決定要吐出什麼。
 * calls 記錄每次收到的 messages，用來檢查 prompt 組得對不對。
 */
export function scriptedProvider(script = async function* () {}) {
  const calls = []
  return {
    calls,
    stream(messages, { signal }) {
      calls.push(messages)
      return script(messages, signal)
    }
  }
}

/**
 * 假的結算 provider：每次被呼叫時，依序從 replies 取出一個回覆（字串或物件，物件會轉成 JSON）。
 * replies 用完之後重複最後一個。函式形式的回覆會收到 messages，可以依內容決定要回什麼。
 *
 * @param {...(string | object | ((messages: any[]) => string | object))} replies
 */
export function settlementReplies(...replies) {
  let index = 0
  return scriptedProvider(async function* (messages) {
    const reply = replies[Math.min(index++, replies.length - 1)] ?? {}
    const value = typeof reply === 'function' ? reply(messages) : reply
    if (value instanceof Error) throw value
    yield typeof value === 'string' ? value : JSON.stringify(value)
  })
}

/** 主回應固定回一段文字的 provider。 */
export const narrator = (text = '故事繼續。') =>
  scriptedProvider(async function* () {
    yield text
  })

/** 把多個檔案寫進 dir：{ 相對路徑: 內容 } */
function writeFiles(dir, files) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), content)
  }
}

/**
 * 測試用的小型遊戲劇本包 quest：
 * - 兩個階段：s1（2 個一般事件 + 大時間點 m1）、s2（1 個一般事件，之後是結局）
 * - 變量 hp、gold，以及隱藏的 secret
 * - 事件：a、b（main）、c（main，只在 s2）、adv（advanced，需要旗標 brave，只在 s2）、r（random）
 */
export const QUEST_FILES = {
  'pack.yaml': `name: Quest
game:
  effects: { perVariableLimit: 5, budget: 8, advancedBudget: 12, retries: 1 }
  randomEventProbability: 0
ui:
  categories:
    - { id: fight, label: 戰鬥, icon: icons/fight.svg }
modules:
  - id: system
  - id: character
  - id: variables
  - id: timeline
  - id: graphrag
    config: { hops: 2, topK: 2 }
  - id: history
  - id: event
`,
  'system.md': 'You narrate a quest.\n',
  'settlement.md': 'You settle rounds.\n',
  'character.yaml': 'name: { type: string, label: 名字, maxLength: 10 }\nclass: { type: enum, label: 職業, options: [knight, mage], default: knight }\n',
  'variables.yaml': `hp: { type: number, label: 生命, min: 0, max: 20, default: 10 }
gold: { type: number, label: 金幣, min: 0, max: 100, default: 5 }
secret: { type: number, label: 秘密, default: 1, visible: false }
`,
  'timeline.yaml': `stages:
  - { id: s1, label: 第一章, eventsBefore: 2, milestone: events/milestones/m1.yaml }
  - { id: s2, label: 第二章, eventsBefore: 1 }
`,
  'events/milestones/m1.yaml': `id: m1
title: 王座之戰
description: 魔王現身。
tags: [魔王]
choices:
  - { id: charge, label: 衝鋒, effects: { hp: -3 } }
  - { id: talk, label: 談判, effects: { gold: 2 } }
`,
  'events/pool/main.yaml': `- id: a
  category: fight
  title: 森林的狼
  description: 一群狼擋住去路。
  tags: [森林]
  choices:
    - { id: fight, label: 戰鬥, hint: 很痛, effects: { hp: -2 }, flags: [brave] }
    - { id: bribe, label: 丟金幣, requires: { path: gold, op: '>=', value: 50 }, effects: { gold: -3 } }
    - { id: run, label: 逃跑, effects: {} }
- id: b
  title: 山洞
  description: 一個陰暗的山洞。
  tags: [山洞]
  choices:
    - { id: enter, label: 進去, effects: { gold: 3 } }
    - { id: leave, label: 離開, effects: {} }
- id: c
  title: 城門
  description: 城門緊閉。
  stages: [s2]
  tags: [城]
  choices:
    - { id: knock, label: 敲門, effects: {} }
- id: adv
  type: advanced
  title: 勇者的試煉
  description: 只有勇者才看得到的門。
  stages: [s2]
  when: { flag: brave }
  probability: 1
  choices:
    - { id: accept, label: 接受, effects: { hp: 5 } }
- id: r
  type: random
  title: 流浪商人
  description: 商人路過。
  choices:
    - { id: buy, label: 買, effects: { gold: -1 } }
`,
  'endings.yaml': `score:
  terms: [{ variable: hp, weight: 1 }]
endings:
  - { id: good, label: 好結局, when: { path: score, op: '>=', value: 10 }, prompt: 寫一個好結局。 }
  - { id: meh, label: 普通結局, prompt: 寫一個普通結局。 }
titles:
  - { id: rich, label: 富翁, when: { path: gold, op: '>=', value: 8 } }
`,
  'knowledge/lore.json': JSON.stringify([
    { id: 'K1', category: 'nature', title: '森林的狼', content: '狼群在森林出沒。', tags: ['森林', '狼'], locations: ['北方森林'], source_type: 'official', verified: true },
    { id: 'K2', category: 'nature', title: '狼的傳說', content: '據說狼會說話。', tags: ['狼'], locations: [], source_type: 'rumor', verified: false },
    { id: 'K3', category: 'city', title: '城門', content: '城門晚上關閉。', tags: ['城'], locations: [], source_type: 'news', verified: false }
  ]),
  'knowledge/aliases.yaml': '森林: [樹林]\n',
  'assets/icons/fight.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>'
}

/**
 * 建立測試用的 app：記憶體資料庫，加上暫存的 demo（純聊天）和 quest（有遊戲規則）劇本包。
 * random 預設永遠回 0：抽事件時總是抽第一個符合的事件，ADVANCED 一旦符合就一定出現。
 */
export function makeTestApp({ provider = scriptedProvider(), settlementProvider, random = () => 0, packs = {} } = {}) {
  const contentDir = mkdtempSync(join(tmpdir(), 'rpl-content-'))
  mkdirSync(join(contentDir, 'demo'))
  writeFileSync(
    join(contentDir, 'demo', 'pack.yaml'),
    'name: Demo\nmodules:\n  - id: system\n  - id: history\n'
  )
  writeFileSync(join(contentDir, 'demo', 'system.md'), 'You narrate.\n')
  writeFiles(join(contentDir, 'quest'), QUEST_FILES)
  for (const [id, files] of Object.entries(packs)) writeFiles(join(contentDir, id), files)

  const store = openStore(':memory:')
  const app = createApp({ store, provider, settlementProvider, contentDir, random })
  return { app, store, provider, settlementProvider, contentDir }
}

const json = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
})

export async function createGame(app, packId = 'demo', character) {
  return app.request('/api/games', json(character === undefined ? { packId } : { packId, character }))
}

/** 對 quest 劇本包開一局並跑完開局回合，回傳遊戲 id 和開局的 SSE 事件。 */
export async function startQuest(app, character = { name: '阿明' }) {
  const id = (await (await createGame(app, 'quest', character)).json()).id
  const events = parseSse(await (await turn(app, id, { start: true })).text())
  return { id, events }
}

/** 送出遊戲回合：body 是 { start: true }、{ choiceId } 或 { text } */
export function turn(app, gameId, body) {
  return app.request(`/api/games/${gameId}/turns`, json(body))
}

/** 送出回合並讀完整個 SSE，回傳解析後的事件。 */
export async function play(app, gameId, body) {
  const res = await turn(app, gameId, body)
  if (!res.headers.get('content-type')?.includes('event-stream')) return { status: res.status, body: await res.json() }
  return { status: res.status, events: parseSse(await res.text()) }
}

export async function getGame(app, gameId) {
  return (await app.request(`/api/games/${gameId}`)).json()
}

export function sendTurn(app, gameId, input) {
  return app.request(`/api/games/${gameId}/turns`, json({ input }))
}

export async function getMessages(app, gameId) {
  const res = await app.request(`/api/games/${gameId}`)
  return (await res.json()).messages
}

/** 把 SSE 回應的文字解析成 [{ event, data }]，data 已經 JSON.parse。 */
export function parseSse(text) {
  return text
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => {
      const lines = block.split('\n')
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim() ?? 'message'
      const data = lines
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n')
      return { event, data: JSON.parse(data) }
    })
}
