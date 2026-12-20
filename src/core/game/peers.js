import { computeEnding } from './ending.js'

/**
 * 同儕與 GalGame 戀愛系統（純函式）。
 * 每局開局時隨機產生一批姓名、性別、科系、性格皆隨機的同屆同學；
 * 隨回合互動增減好感度、自然成為好朋友、觸發告白交往，並在結局算出同學的畢業去向供攀比。
 */

const SURNAMES = [
  '林', '陳', '張', '李', '王', '黃', '吳', '劉', '蔡', '楊',
  '許', '鄭', '謝', '郭', '洪', '周', '徐', '蘇', '葉', '莊',
  '呂', '江', '何', '羅', '高', '蕭', '潘', '簡', '鍾', '彭'
]

const MALE_NAMES = [
  '柏翰', '宇軒', '冠宇', '承翰', '子軒', '家豪', '宗翰', '彥廷', '哲維', '俊傑',
  '冠廷', '宥廷', '品睿', '致遠', '明哲', '奕辰', '楷翔', '秉諺', '皓宇', '博鈞'
]

const FEMALE_NAMES = [
  '佳穎', '雅婷', '怡君', '郁婷', '詩涵', '宜蓁', '思妤', '品妍', '語彤', '芷若',
  '韻如', '昀臻', '心瑜', '若寧', '沛珊', '映潔', '子晴', '羽涵', '宛臻', '千惠'
]

/**
 * 五種同屆性格原型：拉開畢業去向差距，營造強烈攀比感。
 */
const ARCHETYPES = [
  {
    id: 'overachiever',
    label: '卷王學霸',
    init: { academic: 90, skills: 80, social: 68, stress: 52, money: 115, experience: 45 },
    drift: { academic: 4.0, skills: 3.4, social: 2.2, stress: 0.4, money: 1.0, experience: 2.8 },
    statuses: [
      '每天早上八點準時佔領達賢圖書館窗邊',
      '已經開始刷 GRE 單字並聯絡教授寫推薦信',
      '這學期又衝上系排第一，正在準備書卷獎',
      '剛發表完研討會海報，順手投了海外名校申請'
    ]
  },
  {
    id: 'go-getter',
    label: '實戰強者',
    init: { academic: 66, skills: 78, social: 78, stress: 48, money: 115, experience: 42 },
    drift: { academic: 1.6, skills: 2.8, social: 2.6, stress: 0.5, money: 1.4, experience: 2.2 },
    statuses: [
      '最近一邊跑商業競賽一邊面試外商實習',
      '接下系上大活動總召，手機訊息從沒停過',
      '已經拿到知名企業暑期實習 Offer',
      '正在整理作品集，準備畢業直接進一線大廠'
    ]
  },
  {
    id: 'steady',
    label: '穩健日常派',
    init: { academic: 55, skills: 48, social: 52, stress: 35, money: 100, experience: 18 },
    drift: { academic: 1.3, skills: 1.3, social: 1.2, stress: 0.4, money: 0.4, experience: 1.0 },
    statuses: [
      '照著課表穩穩修學分，偶爾跟朋友吃政大後門',
      '正在煩惱這學期通識選課跟期中報告',
      '考完期中終於能去河堤散步放鬆一下',
      '開始慢慢改履歷，思考畢業後要先就業還是考研'
    ]
  },
  {
    id: 'chill',
    label: '佛系摸魚派',
    init: { academic: 42, skills: 38, social: 48, stress: 25, money: 92, experience: 8 },
    drift: { academic: 0.5, skills: 0.6, social: 0.8, stress: 0.6, money: -0.3, experience: 0.4 },
    statuses: [
      '早八又睡過頭，在群組問今天有沒有點名',
      '抱持六十分萬歲原則，最近沉迷追劇與打遊戲',
      '期中考前一晚才開始借筆記臨時抱佛腳',
      '對未來還沒什麼頭緒，決定先過完這學期再說'
    ]
  },
  {
    id: 'slacker',
    label: '擺爛邊緣人',
    init: { academic: 32, skills: 25, social: 22, stress: 45, money: 75, experience: 2 },
    drift: { academic: -0.2, skills: 0.1, social: 0.1, stress: 1.8, money: -1.4, experience: 0.1 },
    statuses: [
      '連續翹了三週必修，正在猶豫要不要期中停修',
      '月底錢包見底，正在看校門口超商徵才公告',
      '報告拖到死線前兩小時才打開空白檔案',
      '學分亮紅燈，每天都在算最低畢業門檻'
    ]
  }
]

/**
 * @typedef {'stranger' | 'acquaintance' | 'close_friend' | 'partner'} PeerRelation
 *
 * @typedef {object} Peer
 * @property {string} id
 * @property {string} name
 * @property {'男' | '女'} gender
 * @property {string} department
 * @property {string} archetype
 * @property {string} archetypeLabel
 * @property {boolean} met
 * @property {number} affinity  0~100
 * @property {PeerRelation} relation
 * @property {boolean} confessed  是否已經告白過
 * @property {string} status  目前近況（顯示在側邊欄）
 * @property {Record<string, number>} variables  同學自己的隱藏數值（算同學畢業去向用）
 */

const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]

const shuffle = (list, random) => {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/**
 * 開局時隨機生成 5 位同屆同學（姓名、性別、科系皆隨機）。
 * 至少保留 1 位同系同學開局即認識，讓側邊欄一開始就有互動對象。
 *
 * @param {string[]} departments  可用科系列表
 * @param {Record<string, unknown> | null} character  玩家角色
 * @param {() => number} [random]
 * @returns {Peer[]}
 */
export function generatePeers(departments, character, random = Math.random) {
  if (!departments.length) return []
  const playerDept = typeof character?.department === 'string' && departments.includes(character.department)
    ? character.department
    : pick(departments, random)

  const usedNames = new Set(character?.name ? [String(character.name)] : [])
  const nextName = (gender) => {
    const pool = gender === '男' ? MALE_NAMES : FEMALE_NAMES
    for (let i = 0; i < 40; i++) {
      const candidate = `${pick(SURNAMES, random)}${pick(pool, random)}`
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate)
        return candidate
      }
    }
    return `${pick(SURNAMES, random)}${pick(pool, random)}`
  }

  const orderedArchetypes = shuffle(ARCHETYPES, random)
  // 每位同學性別完全獨立隨機（不強制保底比例）
  const genders = orderedArchetypes.map(() => (random() < 0.5 ? '男' : '女'))
  const sameDeptIndex = Math.floor(random() * orderedArchetypes.length)

  return orderedArchetypes.map((arch, i) => {
    const gender = genders[i]
    const department = i === sameDeptIndex ? playerDept : pick(departments, random)
    const met = i === sameDeptIndex
    const jitter = () => Math.round((random() - 0.5) * 10)
    const variables = Object.fromEntries(
      Object.entries(arch.init).map(([k, v]) => [k, Math.max(0, Math.min(200, v + jitter()))])
    )
    return {
      id: `peer-${i + 1}`,
      name: nextName(gender),
      gender,
      department,
      archetype: arch.id,
      archetypeLabel: arch.label,
      met,
      affinity: met ? 25 : 0,
      relation: met ? 'acquaintance' : 'stranger',
      confessed: false,
      status: arch.statuses[0],
      variables
    }
  })
}

/**
 * 每回合背景推進同學的數值與近況，讓同學跟玩家一起走過四年大學生活。
 *
 * @param {Peer[]} peers
 * @param {{ stageIndex: number }} timeline
 * @param {() => number} [random]
 * @returns {Peer[]}
 */
export function evolvePeers(peers, timeline, random = Math.random, pace = 1) {
  return peers.map((peer) => {
    const arch = ARCHETYPES.find((a) => a.id === peer.archetype)
    if (!arch) return peer
    const variables = { ...peer.variables }
    for (const [key, step] of Object.entries(arch.drift)) {
      const noise = (random() - 0.5) * 2
      const next = Math.round((variables[key] ?? 0) + step * pace + noise)
      variables[key] = Math.max(0, Math.min(200, next))
    }
    // 若非熱戀狀態，依學期自然輪換近況
    const statusIdx = Math.min(arch.statuses.length - 1, Math.floor(((timeline.stageIndex ?? 0) * pace) / 2))
    const status = peer.relation === 'partner' ? peer.status : arch.statuses[statusIdx] ?? peer.status
    return { ...peer, variables, status }
  })
}

/** 異性同學好感達標後，每回合告白的機率 */
const CONFESSION_CHANCE = 0.45
/** 同性同學好感達標後，每回合告白的機率 */
const SAME_GENDER_CONFESSION_CHANCE = 0.01

/**
 * 檢查是否觸發 GalGame 告白事件：玩家目前單身，且有好感度達 65 以上、尚未告白過的同學。
 * 異性同學每回合有 45% 機率告白，同性同學只有 1%。玩家性別不明時，所有同學都當成異性。
 *
 * @param {Peer[]} peers
 * @param {() => number} [random]
 * @param {string | null} [playerGender]  '男' 或 '女'
 * @returns {Peer | null}
 */
export function findConfessionCandidate(peers, random = Math.random, playerGender = null) {
  if (peers.some((p) => p.relation === 'partner')) return null
  const candidates = peers
    .filter((p) => p.met && !p.confessed && p.affinity >= 65)
    .sort((a, b) => b.affinity - a.affinity)
  if (!candidates.length) return null
  // 只擲一次骰：落在 1% 內時所有人都能告白；落在 45% 內時只有異性。
  // 這樣有異性候選人時，告白機率維持 45%，不會因為多了同性候選人而改變。
  const roll = random()
  if (roll < SAME_GENDER_CONFESSION_CHANCE) return candidates[0]
  if (roll >= CONFESSION_CHANCE) return null
  return candidates.find((p) => !playerGender || p.gender !== playerGender) ?? null
}

export const CONFESSION_PREFIX = 'peer-confession-'

/**
 * 動態組出某位同學的 GalGame 告白事件。
 *
 * @param {Peer} peer
 * @param {string} [playerGender]
 * @returns {import('./definition.js').GameEvent}
 */
export function buildConfessionEvent(peer, playerGender = '男') {
  const roleLabel = playerGender === '女' ? '女朋友' : '男朋友'
  const peerPronoun = peer.gender === '女' ? '她' : '他'
  return {
    id: `${CONFESSION_PREFIX}${peer.id}`,
    type: 'advanced',
    category: 'friends',
    title: `${peer.name}的心意告白`,
    description: `傍晚在醉夢溪畔，${peer.department}的${peer.name}突然停下腳步認真看著你，問你願不願意成為${peerPronoun}的${roleLabel}。`,
    tags: ['告白', '戀愛', '朋友', '醉夢溪'],
    probability: 1,
    repeatable: false,
    choices: [
      {
        id: 'accept-confession',
        label: `答應交往，成為${peer.name}的${roleLabel}`,
        hint: `與${peer.name}正式成為情侶，之後劇情會持續出現。`,
        effects: { social: 6, stress: -6, experience: 4 },
        flags: ['has_partner']
      },
      {
        id: 'reject-confession',
        label: `溫柔婉拒，跟${peer.name}維持好朋友關係`,
        hint: `坦誠自己的想法，不勉強交往。`,
        effects: { stress: 2, experience: 2 },
        flags: []
      }
    ]
  }
}

/**
 * 判斷這回合要讓哪位同學登場（讓 AI 在劇情中點名互動）。
 *
 * @param {Peer[]} peers
 * @param {import('./definition.js').GameEvent | null} event
 * @param {() => number} [random]
 * @returns {Peer | null}
 */
export function pickSpotlitPeer(peers, event, random = Math.random) {
  if (!peers.length || !event) return null
  if (event.id.startsWith(CONFESSION_PREFIX)) {
    const id = event.id.slice(CONFESSION_PREFIX.length)
    return peers.find((p) => p.id === id) ?? null
  }
  // 降低同僚存在感：只有朋友類事件常登場，其他日常事件偶爾巧遇或同組討論，不打擾主軸
  let chance = 0
  if (event.category === 'friends') chance = 0.7
  else if (event.category === 'activities' || event.category === 'food') chance = 0.22
  else if (event.category === 'study' || event.category === 'dorm' || event.category === 'rest') chance = 0.12
  if (random() >= chance) return null

  const met = peers.filter((p) => p.met)
  const unmet = peers.filter((p) => !p.met)
  // 若還沒認識完，有 30% 機率自然認識新同學；否則從已認識的同學挑一位
  if (unmet.length && (!met.length || random() < 0.3)) {
    return pick(unmet, random)
  }
  const weighted = met.flatMap((p) =>
    p.relation === 'partner' ? [p, p] : [p]
  )
  return pick(weighted, random)
}

/**
 * 套用回合結算回傳的同儕關係更新，並自動升級關係階層（好感度 >= 50 成為好朋友）。
 *
 * @param {Peer[]} peers
 * @param {{ id: string, met?: boolean, affinityDelta?: number, status?: string }[]} updates
 * @returns {Peer[]}
 */
export function applyPeerUpdates(peers, updates) {
  if (!updates?.length) return peers
  const byId = new Map(updates.map((u) => [u.id, u]))
  return peers.map((peer) => {
    const u = byId.get(peer.id)
    if (!u) return peer
    const becameMet = peer.met || Boolean(u.met) || (u.affinityDelta ?? 0) !== 0
    const baseAffinity = peer.met ? peer.affinity : becameMet ? 20 : 0
    const delta = Math.max(-15, Math.min(20, Math.round(u.affinityDelta ?? 0)))
    const affinity = becameMet ? Math.max(0, Math.min(100, baseAffinity + delta)) : 0
    let relation = peer.relation
    if (becameMet && relation === 'stranger') relation = 'acquaintance'
    if (relation === 'acquaintance' && affinity >= 50) relation = 'close_friend'
    if (relation === 'close_friend' && affinity < 30) relation = 'acquaintance'
    if (relation === 'partner' && affinity <= 15) relation = 'acquaintance'
    const status = u.status?.trim() ? u.status.trim() : peer.status
    return { ...peer, met: becameMet, affinity, relation, status }
  })
}

/**
 * 畢業時計算同屆同學（伴侶、好朋友、認識的同學）各自的畢業去向與攀比評語。
 *
 * @param {import('./definition.js').GameDefinition} def
 * @param {Peer[]} peers
 * @param {number} playerScore
 */
export function computePeerEndings(def, peers, playerScore) {
  if (!peers.length) return []
  // 優先列出所有認識的同學；若認識不到 3 位，補入同屆代表讓攀比榜有戲劇性
  const met = peers.filter((p) => p.met)
  const pool = met.length >= 3 ? met : peers

  const results = pool.map((peer) => {
    const res = computeEnding(def.endings, peer.variables, { department: peer.department, gender: peer.gender })
    const dest = res.destination
    const diff = res.score - playerScore
    let comparison = '旗鼓相當'
    if (peer.relation === 'partner') {
      comparison = diff >= 25 ? '伴侶超神，你得加把勁' : diff <= -25 ? '你帶著伴侶一起飛' : '攜手邁向人生下一站'
    } else if (dest?.tierId === 'rock-bottom' && playerScore < 45) {
      comparison = '7-11 超商同梯戰友'
    } else if (diff >= 35) {
      comparison = '被人家甩開一大截…'
    } else if (diff >= 15) {
      comparison = '小輸對方一截'
    } else if (diff <= -35) {
      comparison = '你遙遙領先對方！'
    } else if (diff <= -15) {
      comparison = '你略勝一籌'
    }
    return {
      id: peer.id,
      name: peer.name,
      gender: peer.gender,
      department: peer.department,
      relation: peer.met ? peer.relation : 'classmate',
      archetypeLabel: peer.archetypeLabel,
      score: res.score,
      endingLabel: res.label,
      destination: dest ? { tier: dest.tierLabel, title: dest.title, detail: dest.detail } : null,
      comparison
    }
  })

  // 依分數由高到低排序，誰考上哈佛、誰去 7-11 一目了然
  return results.sort((a, b) => b.score - a.score)
}
