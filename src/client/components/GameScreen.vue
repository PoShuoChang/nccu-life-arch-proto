<script setup>
// 有遊戲規則的劇本包的遊玩畫面。
// 一個回合的畫面流程：串流敘事 → 結果蓋章卡 → 轉盤動畫 → 新的事件卡和選項。
import { computed, onMounted, ref } from 'vue'
import { request, streamTurn } from '../api.js'
import ChoiceList from './ChoiceList.vue'
import CustomDecisionModal from './CustomDecisionModal.vue'
import DrawReel from './DrawReel.vue'
import EventCard from './EventCard.vue'
import GraduationCard from './GraduationCard.vue'
import PeerPanel from './PeerPanel.vue'
import ResultStamp from './ResultStamp.vue'
import StageProgress from './StageProgress.vue'
import StatPanel from './StatPanel.vue'
import StoryLog from './StoryLog.vue'

const props = defineProps({
  gameId: { type: String, required: true },
  pack: { type: Object, required: true } // GET /api/packs/:id
})
const emit = defineEmits(['home'])

const game = ref(null)
const phase = ref('loading') // loading | idle | streaming | result | drawing
const streamText = ref('')
const resolvingEvent = ref(null) // 串流期間顯示的事件（玩家正在回應的那一個）
const error = ref('')
const failedBody = ref(null) // 主回應失敗或中斷時，給「重試」用
const settling = ref(false)
const showCustom = ref(false)
const showLog = ref(false)
let controller = null

const state = computed(() => game.value?.state ?? null)
const labels = computed(() => Object.fromEntries(Object.entries(props.pack.variables ?? {}).map(([k, v]) => [k, v.label])))
const categoryOf = (event) => props.pack.categories.find((c) => c.id === event?.category) ?? null
const lastNarrative = computed(() => game.value?.messages.findLast((m) => m.role === 'assistant')?.content ?? '')
const lastMessageId = computed(() => game.value?.messages.at(-1)?.id)
const pending = computed(() => state.value?.settlement === 'pending')
const ended = computed(() => Boolean(state.value?.ending))
const busy = computed(() => phase.value === 'streaming' || settling.value)

async function load() {
  game.value = await request(`/api/games/${props.gameId}`)
}

async function send(body) {
  if (busy.value) return
  error.value = ''
  failedBody.value = null
  showCustom.value = false
  resolvingEvent.value = state.value?.event ?? null
  streamText.value = ''
  phase.value = 'streaming'
  controller = new AbortController()
  let done = null
  try {
    await streamTurn(props.gameId, body, {
      signal: controller.signal,
      onText: (delta) => (streamText.value += delta),
      onDone: (payload) => (done = payload)
    })
    await load()
    if (done?.pending) {
      phase.value = 'idle'
    } else if ('start' in body) {
      phase.value = 'drawing'
    } else {
      phase.value = 'result'
    }
  } catch (e) {
    error.value = controller?.signal.aborted ? '已停止，這個回合沒有保存。' : e.message
    failedBody.value = body
    await load().catch(() => {})
    phase.value = 'idle'
  } finally {
    controller = null
  }
}

function continueAfterResult() {
  phase.value = ended.value || !state.value?.event ? 'idle' : 'drawing'
}

async function resettle() {
  settling.value = true
  error.value = ''
  try {
    await request(`/api/messages/${lastMessageId.value}/settle`, { method: 'POST' })
    await load()
  } catch (e) {
    error.value = `重新結算失敗：${e.message}`
  } finally {
    settling.value = false
  }
}

onMounted(async () => {
  await load()
  if (!state.value.started) await send({ start: true })
  else phase.value = 'idle'
})
</script>

<template>
  <section v-if="game" class="game">
    <header class="game-top">
      <div class="player">
        <div class="avatar" aria-hidden="true">{{ (game.character?.name ?? '?').slice(0, 1) }}</div>
        <div>
          <h2>{{ game.character?.name ?? '玩家' }}</h2>
          <p>
            {{ pack.name }}<template v-if="game.character?.department">・{{ game.character.department }}</template
            ><template v-if="game.character?.gender">（{{ game.character.gender }}）</template>
          </p>
        </div>
      </div>
      <div class="controls">
        <button class="quiet" type="button" @click="showLog = true">故事紀錄</button>
        <button class="quiet" type="button" :disabled="phase === 'streaming'" @click="emit('home')">回到開始畫面</button>
      </div>
    </header>

    <StageProgress :stages="pack.stages" :timeline="state.timeline" />

    <div class="layout">
      <aside class="sidebar">
        <StatPanel :variables="pack.variables" :values="state.variables ?? {}" :effects="phase === 'result' ? state.effects : {}" />
        <PeerPanel v-if="state.peers" :peers="state.peers" />
      </aside>

      <div class="center">
        <!-- 串流中：開局直接顯示串流；一般回合顯示等待提示，避免把新劇情提前貼在舊事件下 -->
        <template v-if="phase === 'streaming' || phase === 'loading'">
          <EventCard
            v-if="phase === 'streaming' && !resolvingEvent"
            :event="null"
            :category="null"
            :narrative="streamText"
            :streaming="true"
            :stage-label="state.timeline?.label ?? ''"
          />
          <div v-if="phase === 'streaming'" class="notice">
            <span>{{ resolvingEvent ? '正在結算結果並生成下一個事件…' : streamText ? '故事正在展開…' : '正在想像接下來的發展…' }}</span>
            <button class="danger-quiet" type="button" @click="controller?.abort()">停止</button>
          </div>
        </template>

        <!-- 剛結算完：只顯示舊事件的結果蓋章卡，不混入新事件劇情 -->
        <template v-else-if="phase === 'result'">
          <ResultStamp v-if="state.resolved" :resolved="state.resolved" :effects="state.effects" :labels="labels" @continue="continueAfterResult" />
        </template>

        <!-- 平常：目前的事件、選項，或結局 -->
        <template v-else>
          <EventCard
            v-if="state.started"
            :event="ended ? null : state.event"
            :category="categoryOf(state.event)"
            :narrative="lastNarrative"
            :stage-label="state.timeline?.label ?? ''"
          />
          <GraduationCard v-if="ended" :ending="state.ending" :values="state.variables" :labels="labels" @home="emit('home')" />
          <template v-else-if="state.started">
            <div v-if="pending" class="notice alert">
              <span>這回合的結算失敗了，敘事已經保存。重新結算後才能繼續。</span>
              <button class="quiet" type="button" :disabled="settling" @click="resettle">{{ settling ? '結算中…' : '重新結算' }}</button>
            </div>
            <ChoiceList :options="state.options" :disabled="busy || pending" @choose="(id) => send({ choiceId: id })" @custom="showCustom = true" />
          </template>
        </template>

        <div v-if="error" class="notice alert" role="alert">
          <span>{{ error }}</span>
          <button v-if="failedBody" class="quiet" type="button" @click="send(failedBody)">重試</button>
        </div>
      </div>
    </div>

    <DrawReel v-if="phase === 'drawing'" :categories="pack.categories" :target="state.event?.category" @done="phase = 'idle'" />
    <CustomDecisionModal v-if="showCustom" @close="showCustom = false" @submit="(text) => send({ text })" />
    <StoryLog v-if="showLog" :messages="game.messages" :labels="labels" @close="showLog = false" />
  </section>
</template>

<style scoped>
.game { display: grid; gap: 18px; }
.game-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.player { display: flex; align-items: center; gap: 14px; }
.avatar { display: grid; place-items: center; width: 56px; height: 56px; border: 2px solid var(--rpl-ink); border-radius: 50%; background: var(--rpl-highlight); font-size: 24px; font-weight: 900; }
.game-top h2 { font-size: 24px; margin: 2px 0; }
.game-top p { color: var(--rpl-muted); margin: 0; font-size: 14px; }
.controls { display: flex; gap: 8px; }
.layout { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 20px; align-items: start; }
.sidebar { display: grid; gap: 16px; }
.center { display: grid; gap: 16px; min-width: 0; }
@media (max-width: 860px) {
  .layout { grid-template-columns: 1fr; }
}
</style>
