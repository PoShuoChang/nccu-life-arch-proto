<script setup>
// 純聊天的劇本包（沒有 game 區塊）用的簡單對話畫面。
import { nextTick, onMounted, ref } from 'vue'
import { request, streamTurn } from '../api.js'

const props = defineProps({ gameId: { type: String, required: true } })

const messages = ref([])
const input = ref('')
const pendingInput = ref(null) // 送出中的玩家訊息；null 代表目前沒有回合在跑
const streamed = ref('')
const error = ref(null)
const failedInput = ref(null)
const log = ref(null)
let controller = null

async function scrollToEnd() {
  await nextTick()
  log.value?.scrollTo({ top: log.value.scrollHeight })
}

async function load() {
  messages.value = (await request(`/api/games/${props.gameId}`)).messages
  await scrollToEnd()
}

async function send(text) {
  if (controller || !text.trim()) return
  error.value = null
  failedInput.value = null
  pendingInput.value = text
  streamed.value = ''
  input.value = ''
  controller = new AbortController()
  await scrollToEnd()
  try {
    await streamTurn(props.gameId, { input: text }, {
      signal: controller.signal,
      onText: (delta) => { streamed.value += delta; scrollToEnd() },
      onDone: load
    })
  } catch (e) {
    error.value = controller?.signal.aborted ? '已停止，這個回合沒有保存。' : e.message
    failedInput.value = text
  } finally {
    controller = null
    pendingInput.value = null
    streamed.value = ''
  }
}

function onKeydown(event) {
  // isComposing：用注音、倉頡選字時按 Enter 是在選字，不是送出
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    send(input.value)
  }
}

onMounted(load)
</script>

<template>
  <section class="panel chat">
    <div ref="log" class="log">
      <p v-if="!messages.length && pendingInput === null" class="muted hint">說點什麼來開始吧。</p>
      <article v-for="m in messages" :key="m.id" :class="['msg', m.role]">{{ m.content }}</article>
      <template v-if="pendingInput !== null">
        <article class="msg user">{{ pendingInput }}</article>
        <article class="msg assistant streaming">{{ streamed }}</article>
      </template>
    </div>
    <p v-if="error" class="notice alert">
      {{ error }}
      <button v-if="failedInput" class="quiet" @click="send(failedInput)">重試</button>
    </p>
    <form class="composer" @submit.prevent="send(input)">
      <textarea v-model="input" rows="2" placeholder="輸入你的行動（Enter 送出，Shift+Enter 換行）" :disabled="pendingInput !== null" @keydown="onKeydown" />
      <button v-if="pendingInput !== null" type="button" class="danger-quiet" @click="controller?.abort()">停止</button>
      <button v-else class="primary send" :disabled="!input.trim()">送出</button>
    </form>
  </section>
</template>

<style scoped>
.chat { display: flex; flex-direction: column; height: 72vh; }
.log { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-bottom: 12px; }
.hint { text-align: center; margin-top: 20vh; }
.msg { white-space: pre-wrap; line-height: 1.8; padding: 10px 14px; border-radius: 14px; max-width: 88%; border: 1.5px solid var(--rpl-line); }
.msg.user { align-self: flex-end; background: #fff1d5; }
.msg.assistant { align-self: flex-start; background: #fffdf6; }
.composer { display: flex; gap: 8px; padding-top: 12px; border-top: 1px dashed var(--rpl-line); }
.composer textarea { flex: 1; resize: none; }
.send { width: auto; }
</style>
