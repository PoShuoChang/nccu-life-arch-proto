<script setup>
// 開始畫面：選劇本包、填建角表單，以及「繼續遊戲」清單。
import { computed, onMounted, ref, watch } from 'vue'
import { request } from '../api.js'

const emit = defineEmits(['open'])

const packs = ref([])
const packId = ref('')
const packInfo = ref(null)
const character = ref({})
const games = ref([])
const error = ref('')
const fieldErrors = ref({})
const busy = ref(false)

const fields = computed(() => Object.entries(packInfo.value?.character ?? {}))

const SURNAMES = [
  '林', '陳', '張', '李', '王', '黃', '吳', '劉', '蔡', '楊',
  '許', '鄭', '謝', '郭', '洪', '周', '徐', '蘇', '葉', '莊',
  '呂', '江', '何', '羅', '高', '蕭', '潘', '簡', '鍾', '彭'
]
const MALE_GIVEN = [
  '柏翰', '宇軒', '冠宇', '承翰', '子軒', '家豪', '宗翰', '彥廷', '哲維', '俊傑',
  '冠廷', '宥廷', '品睿', '致遠', '明哲', '奕辰', '楷翔', '秉諺', '皓宇', '博鈞'
]
const FEMALE_GIVEN = [
  '佳穎', '雅婷', '怡君', '郁婷', '詩涵', '宜蓁', '思妤', '品妍', '語彤', '芷若',
  '韻如', '昀臻', '心瑜', '若寧', '沛珊', '映潔', '子晴', '羽涵', '宛臻', '千惠'
]
const pickRandom = (list) => list[Math.floor(Math.random() * list.length)]

function randomizeCharacter() {
  const defs = packInfo.value?.character
  if (!defs) return
  const next = {}
  // 先擲性別，讓名字可以對應男／女
  if (defs.gender?.type === 'enum' && defs.gender.options?.length) {
    next.gender = pickRandom(defs.gender.options)
  }
  const gender = next.gender ?? (Math.random() < 0.5 ? '男' : '女')
  for (const [key, def] of Object.entries(defs)) {
    if (key in next) continue
    if (def.type === 'enum' && def.options?.length) {
      const pool = def.options.filter((o) => o !== '其他')
      next[key] = pickRandom(pool.length ? pool : def.options)
    } else if (def.type === 'number') {
      const min = def.min ?? 0
      const max = def.max ?? 100
      next[key] = Math.floor(min + Math.random() * (max - min + 1))
    } else {
      const given = gender === '女' ? FEMALE_GIVEN : MALE_GIVEN
      next[key] = `${pickRandom(SURNAMES)}${pickRandom(given)}`
    }
  }
  character.value = next
  fieldErrors.value = {}
}

async function randomStart() {
  if (!packId.value || busy.value) return
  randomizeCharacter()
  await start()
}

async function loadGames() {
  try {
    games.value = await request('/api/games')
  } catch (e) {
    error.value = `無法載入遊戲清單：${e.message}`
  }
}

watch(packId, async (id) => {
  packInfo.value = null
  fieldErrors.value = {}
  if (!id) return
  packInfo.value = await request(`/api/packs/${id}`)
  character.value = Object.fromEntries(
    Object.entries(packInfo.value.character ?? {}).map(([key, def]) => [key, def.default ?? (def.type === 'enum' ? def.options[0] : '')])
  )
})

async function start() {
  error.value = ''
  fieldErrors.value = {}
  busy.value = true
  try {
    const body = { packId: packId.value }
    if (packInfo.value?.character) body.character = character.value
    const game = await request('/api/games', { method: 'POST', body })
    emit('open', game.id)
  } catch (e) {
    if (e.fields) fieldErrors.value = Object.fromEntries(e.fields.map((f) => [f.path, f.message]))
    error.value = e.fields ? '請檢查標示的欄位。' : e.message
  } finally {
    busy.value = false
  }
}

async function remove(game) {
  if (!confirm(`刪除「${game.characterName ?? game.packName}」的遊戲？這個動作無法復原。`)) return
  await request(`/api/games/${game.id}`, { method: 'DELETE' })
  await loadGames()
}

const formatTime = (iso) => new Date(iso).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })

onMounted(async () => {
  try {
    packs.value = await request('/api/packs')
    packId.value = packs.value.find((p) => p.hasGame)?.id ?? packs.value[0]?.id ?? ''
  } catch (e) {
    error.value = `無法載入劇本包：${e.message}`
  }
  await loadGames()
})
</script>

<template>
  <section class="start-grid">
    <form class="panel" @submit.prevent="start">
      <div class="panel-title">
        <h2>開始新遊戲</h2>
        <button v-if="fields.length" class="quiet" type="button" :disabled="busy" @click="randomizeCharacter">擲骰子</button>
      </div>
      <label>
        劇本包
        <select v-model="packId">
          <option v-for="p in packs" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label v-for="[key, def] in fields" :key="key">
        {{ def.label ?? key }}
        <select v-if="def.type === 'enum'" v-model="character[key]">
          <option v-for="o in def.options" :key="o" :value="o">{{ o }}</option>
        </select>
        <input v-else-if="def.type === 'number'" v-model.number="character[key]" type="number" :min="def.min" :max="def.max" />
        <input v-else v-model="character[key]" :maxlength="def.maxLength" required :placeholder="`輸入${def.label ?? key}`" />
        <small v-if="fieldErrors[key]" class="error">{{ fieldErrors[key] }}</small>
      </label>
      <div class="actions">
        <button class="primary" :disabled="!packId || busy">開始 <span>→</span></button>
        <button v-if="fields.length" class="random-start" type="button" :disabled="!packId || busy" @click="randomStart">隨機開始 <span>→</span></button>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
    </form>

    <section class="panel">
      <div class="panel-title">
        <h2>繼續遊戲</h2>
        <button class="quiet" type="button" @click="loadGames">重新整理</button>
      </div>
      <p v-if="!games.length" class="muted">還沒有遊戲。</p>
      <ul class="saved-games">
        <li v-for="g in games" :key="g.id">
          <button class="saved-game" type="button" @click="emit('open', g.id)">
            <b>{{ g.characterName || '（未命名）' }}</b>
            <span>{{ g.packName }}<template v-if="g.stageLabel">・{{ g.stageLabel }}</template><template v-if="g.ended">・已畢業</template></span>
            <small>{{ formatTime(g.updatedAt) }}</small>
          </button>
          <button class="danger-quiet" type="button" :aria-label="`刪除 ${g.characterName}`" @click="remove(g)">刪除</button>
        </li>
      </ul>
    </section>
  </section>
</template>

<style scoped>
.start-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 24px; align-items: start; }
.start-grid .panel { padding: 28px; }
form { display: grid; gap: 16px; }
h2 { font-size: 22px; margin: 0 0 6px; }
label { display: grid; gap: 8px; font-size: 15px; font-weight: 700; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.actions button { flex: 1; justify-content: center; }
.random-start {
  display: inline-flex; align-items: center; gap: 6px; padding: 12px 18px; border-radius: 14px;
  border: 2px solid var(--rpl-brand); background: #fff9e9; color: var(--rpl-brand);
  font-size: 15px; font-weight: 800; cursor: pointer; transition: background .12s, transform .12s;
}
.random-start:hover:not(:disabled) { background: #ffecc2; transform: translateY(-1px); }
.random-start:disabled { opacity: 0.5; cursor: not-allowed; }
.saved-games { display: grid; gap: 9px; margin: 6px 0 0; padding: 0; list-style: none; max-height: 420px; overflow: auto; }
.saved-games li { display: flex; gap: 8px; align-items: stretch; }
.saved-game {
  flex: 1; display: grid; gap: 4px; text-align: left; padding: 12px 16px; border: 1.5px solid var(--rpl-line);
  background: #fffdf6; border-radius: 14px; transition: border-color .12s, background .12s;
}
.saved-game:hover { border-color: var(--rpl-brand); background: #fff1d5; }
.saved-game span, .saved-game small { font-size: 13px; color: var(--rpl-muted); }
</style>
