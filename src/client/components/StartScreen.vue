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
      <h2>開始新遊戲</h2>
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
      <button class="primary" :disabled="!packId || busy">開始 <span>→</span></button>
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
.saved-games { display: grid; gap: 9px; margin: 6px 0 0; padding: 0; list-style: none; max-height: 420px; overflow: auto; }
.saved-games li { display: flex; gap: 8px; align-items: stretch; }
.saved-game {
  flex: 1; display: grid; gap: 4px; text-align: left; padding: 12px 16px; border: 1.5px solid var(--rpl-line);
  background: #fffdf6; border-radius: 14px; transition: border-color .12s, background .12s;
}
.saved-game:hover { border-color: var(--rpl-brand); background: #fff1d5; }
.saved-game span, .saved-game small { font-size: 13px; color: var(--rpl-muted); }
</style>
