import { defaultValues } from '../fields.js'
import { describeCondition, evaluate } from './conditions.js'
import { computeEnding } from './ending.js'
import {
  buildConfessionEvent,
  computePeerEndings,
  CONFESSION_PREFIX,
  evolvePeers,
  findConfessionCandidate,
  generatePeers,
  pickSpotlitPeer
} from './peers.js'

/**
 * @typedef {import('./definition.js').GameDefinition} GameDefinition
 * @typedef {import('./definition.js').GameEvent} GameEvent
 * @typedef {import('./peers.js').Peer} Peer
 *
 * @typedef {object} Option  顯示給玩家的選項
 * @property {string} id  作者選項沿用自己的 id；AI 新增的是 ai-1、ai-2……
 * @property {string} label
 * @property {string} hint
 * @property {'authored' | 'ai'} origin
 *
 * @typedef {object} Decision  玩家對某個事件的決定
 * @property {string | null} eventId  null 代表沒有事件可抽時的自由發揮
 * @property {string} title
 * @property {string | null} choiceId  自訂決定時是 null
 * @property {string} label  選項文字或自訂的內容
 * @property {boolean} custom
 *
 * @typedef {object} Snapshot  AI 訊息當下的遊戲狀態（ADR-0002）
 * @property {Record<string, number>} variables
 * @property {string[]} flags
 * @property {{ stageIndex: number, count: number }} timeline
 * @property {string[]} drawn  抽過的事件 id
 * @property {{ stageId: string, text: string }[]} summaries
 * @property {Peer[]} [peers]  本局隨機產生的同屆同學清單
 * @property {string | null} [spotlitPeerId]  這則訊息事件中登場的同學 id
 * @property {{ eventId: string | null, type: string, options: Option[] } | null} current  這則訊息提出的事件；結局之後是 null
 * @property {Decision | null} resolved  這則訊息寫了哪個決定的後果；開局回合是 null
 * @property {Record<string, number>} effects  這回合實際造成的數值變化
 * @property {'settled' | 'pending'} settlement
 * @property {{ id: string, label: string, score: number, titles: { id: string, label: string }[], destination?: any, peerEndings?: any[] } | null} ending
 *
 * @typedef {object} RoundState  放進 ctx.state，讓模組產生片段
 * @property {Record<string, number>} variables
 * @property {string[]} flags
 * @property {{ stageIndex: number, count: number, stage: import('./definition.js').Stage }} timeline  這回合結束後的位置
 * @property {Record<string, unknown> | null} character
 * @property {Peer[]} peers
 * @property {Peer | null} spotlitPeer
 * @property {{ event: GameEvent | null, decision: Decision } | null} resolving  玩家這回合回應的事件
 * @property {GameEvent | null} next  這回合要提出的事件
 * @property {boolean} free  沒有符合條件的一般事件，要 AI 依世界觀自由發揮
 * @property {(import('./ending.js').EndingResult & { peerEndings?: any[] }) | null} ending
 * @property {{ stageId: string, text: string }[]} summaries
 * @property {GameDefinition} def
 */

/**
 * 依 eventId 找出事件定義（支援動態產生的 GalGame 告白事件）。
 *
 * @param {GameDefinition} def
 * @param {string | null | undefined} eventId
 * @param {Peer[]} [peers]
 * @param {Record<string, unknown> | null} [character]
 * @returns {GameEvent | null}
 */
export function resolveEvent(def, eventId, peers = [], character = null) {
  if (!eventId) return null
  if (eventId.startsWith(CONFESSION_PREFIX)) {
    const peerId = eventId.slice(CONFESSION_PREFIX.length)
    const peer = peers.find((p) => p.id === peerId)
    return peer ? buildConfessionEvent(peer, typeof character?.gender === 'string' ? character.gender : '男') : null
  }
  return def.events.get(eventId) ?? null
}

/** @param {GameDefinition} def @returns {Snapshot} */
export function initialSnapshot(def) {
  return {
    variables: defaultValues(def.variables),
    flags: [],
    timeline: { stageIndex: 0, count: 0 },
    drawn: [],
    summaries: [],
    peers: [],
    spotlitPeerId: null,
    current: null,
    resolved: null,
    effects: {},
    settlement: 'settled',
    ending: null
  }
}

/** 事件裡作者寫的選項，原封不動轉成顯示用的格式。 @param {GameEvent} event @returns {Option[]} */
export function authoredOptions(event) {
  return event.choices.map((c) => ({ id: c.id, label: c.label, hint: c.hint ?? '', origin: 'authored' }))
}

/**
 * 每個選項現在能不能選。AI 新增的選項沒有需求條件，永遠可以選。
 *
 * @param {GameDefinition} def
 * @param {Snapshot} snapshot
 * @param {Record<string, unknown> | null} [character]
 * @returns {(Option & { disabled: boolean, reason: string })[]}
 */
export function availableOptions(def, snapshot, character = null) {
  if (!snapshot.current) return []
  const event = resolveEvent(def, snapshot.current.eventId, snapshot.peers ?? [], character)
  return snapshot.current.options.map((option) => {
    const choice = option.origin === 'authored' ? event?.choices.find((c) => c.id === option.id) : null
    const ok = evaluate(choice?.requires, { variables: snapshot.variables, flags: snapshot.flags, character })
    return {
      ...option,
      disabled: !ok,
      reason: ok ? '' : describeCondition(choice.requires, def.variableLabels)
    }
  })
}

/**
 * 檢查玩家的決定能不能送出。可以的話回傳 null，否則回傳原因。
 *
 * @param {GameDefinition} def
 * @param {Snapshot} snapshot  head 的快照
 * @param {{ choiceId: string } | { text: string }} decision
 * @param {Record<string, unknown> | null} [character]
 * @returns {string | null}
 */
export function checkDecision(def, snapshot, decision, character = null) {
  if (snapshot.ending || !snapshot.current) return 'The game has ended'
  if ('text' in decision) return null
  const option = availableOptions(def, snapshot, character).find((o) => o.id === decision.choiceId)
  if (!option) return `Unknown choice: ${decision.choiceId}`
  if (option.disabled) return `Choice not available: ${option.reason}`
  return null
}

/**
 * 決定下一個事件。順序：大時間點（或結局）→ ADVANCED → RANDOM → MAIN。
 *
 * @param {GameDefinition} def
 * @param {{ variables: Record<string, number>, flags: string[], timeline: { stageIndex: number, count: number }, drawn: string[], character?: Record<string, unknown> | null }} state
 * @param {() => number} random
 * @returns {{ kind: 'event', event: GameEvent } | { kind: 'ending' } | { kind: 'free' }}
 */
export function pickNext(def, state, random) {
  const stage = def.stages[state.timeline.stageIndex]
  if (state.timeline.count >= stage.eventsBefore) {
    return stage.milestone ? { kind: 'event', event: stage.milestone } : { kind: 'ending' }
  }

  const scope = { variables: state.variables, flags: state.flags, character: state.character ?? null }
  const eligible = (event) =>
    (!event.stages || event.stages.includes(stage.id)) &&
    (event.repeatable || !state.drawn.includes(event.id)) &&
    evaluate(event.when, scope)
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]

  for (const event of def.pool) {
    if (event.type === 'advanced' && eligible(event) && random() < event.probability) {
      return { kind: 'event', event }
    }
  }

  if (def.randomEventProbability > 0 && random() < def.randomEventProbability) {
    const randoms = def.pool.filter((e) => e.type === 'random' && eligible(e))
    if (randoms.length) return { kind: 'event', event: pick(randoms) }
  }

  const mains = def.pool.filter((e) => e.type === 'main' && eligible(e))
  return mains.length ? { kind: 'event', event: pick(mains) } : { kind: 'free' }
}

/**
 * @typedef {object} PreparedRound
 * @property {RoundState} state
 * @property {Snapshot} draft  結算之前的快照（settlement 是 pending）
 * @property {string[]} warnings
 */

/**
 * 回合開始前：套用玩家選項的旗標、推進時間軸與同儕、抽下一個事件（或告白／結局）。
 * 純函式，不會改動傳入的快照。
 *
 * @param {GameDefinition} def
 * @param {Snapshot | null} prev  head 的快照；開局回合是 null
 * @param {{ choiceId: string } | { text: string } | null} decision  開局回合是 null
 * @param {Record<string, unknown> | null} character
 * @param {() => number} [random]
 * @returns {PreparedRound}
 */
export function prepareRound(def, prev, decision, character, random = Math.random) {
  const base = prev ?? initialSnapshot(def)
  const variables = { ...base.variables }
  const flags = [...base.flags]
  const timeline = { ...base.timeline }
  const drawn = [...base.drawn]
  const warnings = []

  /** @type {Peer[]} */
  let peers =
    !prev && def.peersEnabled
      ? generatePeers(def.departments, character, random)
      : (base.peers ?? []).map((p) => ({ ...p, variables: { ...p.variables } }))

  /** @type {RoundState['resolving']} */
  let resolving = null
  if (prev?.current && decision) {
    const event = resolveEvent(def, prev.current.eventId, peers, character)
    const title = event?.title ?? '自由發揮'
    /** @type {Decision} */
    let resolved
    if ('text' in decision) {
      resolved = { eventId: event?.id ?? null, title, choiceId: null, label: decision.text, custom: true }
    } else {
      const option = prev.current.options.find((o) => o.id === decision.choiceId)
      resolved = { eventId: event?.id ?? null, title, choiceId: decision.choiceId, label: option?.label ?? decision.choiceId, custom: false }
      const choice = option?.origin === 'authored' ? event?.choices.find((c) => c.id === option.id) : null
      for (const flag of choice?.flags ?? []) if (!flags.includes(flag)) flags.push(flag)
    }
    resolving = { event, decision: resolved }

    // 處理 GalGame 告白回應
    if (event?.id?.startsWith(CONFESSION_PREFIX)) {
      const peerId = event.id.slice(CONFESSION_PREFIX.length)
      const peer = peers.find((p) => p.id === peerId)
      if (peer) {
        peer.confessed = true
        if (resolved.choiceId === 'accept-confession') {
          peer.relation = 'partner'
          peer.affinity = Math.min(100, peer.affinity + 15)
          peer.status = '正和你熱戀中，最近臉上總是掛著笑容'
        } else {
          peer.affinity = Math.max(40, peer.affinity - 10)
          peer.status = '雖然有點失落，但還是尊重你的決定'
        }
      }
    } else if (prev.spotlitPeerId) {
      // 上一回合登場的新同學正式成為認識的同學
      const metPeer = peers.find((p) => p.id === prev.spotlitPeerId)
      if (metPeer && !metPeer.met) {
        metPeer.met = true
        metPeer.relation = 'acquaintance'
        metPeer.affinity = Math.max(20, metPeer.affinity)
      }
    }

    if (!event || event.type === 'main') timeline.count += 1
    if (event?.type === 'milestone') {
      timeline.stageIndex += 1
      timeline.count = 0
    }
    if (peers.length) {
      const totalQuota = def.stages.reduce((sum, s) => sum + s.eventsBefore, 0)
      const pace = totalQuota > 0 ? Math.max(1, 20 / totalQuota) : 1
      peers = evolvePeers(peers, timeline, random, pace)
    }
  }

  const stage = def.stages[timeline.stageIndex]
  let picked = null
  if (peers.length && timeline.count < stage.eventsBefore) {
    const playerGender = typeof character?.gender === 'string' ? character.gender : null
    const confessor = findConfessionCandidate(peers, random, playerGender)
    if (confessor) {
      picked = {
        kind: 'event',
        event: buildConfessionEvent(confessor, typeof character?.gender === 'string' ? character.gender : '男')
      }
    }
  }
  if (!picked) {
    picked = pickNext(def, { variables, flags, timeline, drawn, character }, random)
  }

  let next = null
  let ending = null
  let peerEndings = []
  if (picked.kind === 'event') {
    next = picked.event
    if (!next.id.startsWith(CONFESSION_PREFIX)) drawn.push(next.id)
  } else if (picked.kind === 'ending') {
    // 用這回合效果套用前的數值計算，AI 寫畢業敘事時看到的評級和最後的結果一致。
    ending = computeEnding(def.endings, variables, character)
    if (peers.length) {
      peerEndings = computePeerEndings(def, peers, ending.score)
      ending = { ...ending, peerEndings }
    }
  } else {
    warnings.push('No eligible event left in the pool; the narrator improvises this one')
  }

  const spotlitPeer = peers.length && next ? pickSpotlitPeer(peers, next, random) : null

  /** @type {Snapshot} */
  const draft = {
    variables,
    flags,
    timeline,
    drawn,
    summaries: [...base.summaries],
    ...(peers.length ? { peers, spotlitPeerId: spotlitPeer?.id ?? null } : {}),
    current: next
      ? { eventId: next.id, type: next.type, options: authoredOptions(next) }
      : picked.kind === 'free'
        ? { eventId: null, type: 'free', options: [] }
        : null,
    resolved: resolving?.decision ?? null,
    effects: {},
    settlement: 'pending',
    ending: ending && {
      id: ending.id,
      label: ending.label,
      score: ending.score,
      titles: ending.titles,
      ...(ending.destination
        ? {
            destination: {
              tier: ending.destination.tierLabel,
              title: ending.destination.title,
              detail: ending.destination.detail
            }
          }
        : {}),
      ...(peerEndings.length ? { peerEndings } : {})
    }
  }

  return {
    state: {
      variables,
      flags,
      timeline: { ...timeline, stage: def.stages[timeline.stageIndex] },
      character,
      peers,
      spotlitPeer,
      resolving,
      next,
      free: picked.kind === 'free',
      ending,
      summaries: base.summaries,
      def
    },
    draft,
    warnings
  }
}

/**
 * 目前階段的訊息：最後一個階段摘要產生之後的訊息（包含產生摘要的那一回合）。
 * 還沒有任何摘要時，就是全部的訊息。
 *
 * @template {{ role: string, snapshot?: any }} M
 * @param {M[]} history
 * @param {number} summaryCount  目前已經有幾個階段摘要
 * @returns {M[]}
 */
export function currentStageMessages(history, summaryCount) {
  if (summaryCount === 0) return history
  const index = history.findIndex(
    (m) => m.role === 'assistant' && (m.snapshot?.summaries?.length ?? 0) >= summaryCount
  )
  if (index === -1) return history
  return history.slice(Math.max(0, index - 1))
}

/**
 * 開局回合的玩家訊息：由程式依角色資料產生，前端不顯示。
 *
 * @param {Record<string, import('../fields.js').FieldDef> | null} fields
 * @param {Record<string, unknown> | null} character
 */
export function openingInput(fields, character) {
  const parts = Object.entries(character ?? {}).map(
    ([key, value]) => `${fields?.[key]?.label ?? key}：${value}`
  )
  return parts.length ? `（遊戲開始）我的角色——${parts.join('、')}。` : '（遊戲開始）'
}

/** 玩家選了選項時，寫進訊息紀錄的文字。 @param {Decision} decision */
export function decisionInput(decision) {
  return decision.custom ? decision.label : `我選擇：${decision.label}`
}
