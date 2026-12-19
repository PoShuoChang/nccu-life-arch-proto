<script setup>
import { nextTick, onMounted, ref } from 'vue'
import { readSse } from './sse.js'

const PACK_ID = 'minimal'
const GAME_KEY = 'roleplaylab.gameId' // localStorage 裡記住目前這局遊戲

const gameId = ref(null)
const messages = ref([]) // 已寫入的訊息 [{ id, role, content }]
const input = ref('')
const pendingInput = ref(null) // 送出中的玩家訊息；null 代表目前沒有回合在跑
const streamed = ref('') // 正在串流的 AI 回應
const error = ref(null)
const failedInput = ref(null) // 失敗的輸入，給「重試」按鈕用
const messageList = ref(null) // 訊息列表的 DOM 元素，用來捲動到底
let controller = null // 用來中斷目前的回合

async function scrollToEnd() {
  await nextTick() // 等 Vue 更新完 DOM 再捲動
  messageList.value?.scrollTo({ top: messageList.value.scrollHeight })
}

async function loadGame(id) {
  const res = await fetch(`/api/games/${id}`)
  if (!res.ok) return false
  messages.value = (await res.json()).messages
  gameId.value = id
  await scrollToEnd()
  return true
}

async function newGame() {
  error.value = null
  failedInput.value = null
  const res = await fetch('/api/games', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ packId: PACK_ID })
  })
  const body = await res.json()
  if (!res.ok) {
    error.value = body.error
    return
  }
  localStorage.setItem(GAME_KEY, body.id)
  await loadGame(body.id)
}

async function send(text) {
  if (!gameId.value || controller || !text.trim()) return
  error.value = null
  failedInput.value = null
  pendingInput.value = text
  streamed.value = ''
  input.value = ''
  controller = new AbortController()
  await scrollToEnd()

  try {
    const res = await fetch(`/api/games/${gameId.value}/turns`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: text }),
      signal: controller.signal
    })
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => ({}))
      throw new Error(body.error ?? `HTTP ${res.status}`)
    }

    for await (const { event, data } of readSse(res.body)) {
      const payload = JSON.parse(data)
      if (event === 'text') {
        streamed.value += payload.delta
        await scrollToEnd()
      } else if (event === 'error') {
        throw new Error(payload.message)
      } else if (event === 'done') {
        await loadGame(gameId.value) // 重新讀取已寫入的訊息
      }
    }
  } catch (e) {
    error.value = controller?.signal.aborted ? '已停止，這個回合沒有保存。' : e.message
    failedInput.value = text
  } finally {
    controller = null
    pendingInput.value = null
    streamed.value = ''
  }
}

function stop() {
  controller?.abort()
}

function onKeydown(event) {
  // isComposing：用注音、倉頡選字時按 Enter 是在選字，不是送出
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    send(input.value)
  }
}

onMounted(async () => {
  const saved = localStorage.getItem(GAME_KEY)
  if (!saved || !(await loadGame(saved))) await newGame()
})
</script>

<template>
  <main class="app">
    <header>
      <h1>RolePlayLab</h1>
      <button class="secondary" :disabled="pendingInput !== null" @click="newGame">新遊戲</button>
    </header>

    <section ref="messageList" class="log">
      <p v-if="!messages.length && pendingInput === null" class="hint">說點什麼來開始吧。</p>
      <article v-for="m in messages" :key="m.id" :class="['msg', m.role]">{{ m.content }}</article>
      <template v-if="pendingInput !== null">
        <article class="msg user">{{ pendingInput }}</article>
        <article class="msg assistant streaming">{{ streamed || '…' }}</article>
      </template>
    </section>

    <p v-if="error" class="error">
      {{ error }}
      <button v-if="failedInput" class="secondary" @click="send(failedInput)">重試</button>
    </p>

    <form class="composer" @submit.prevent="send(input)">
      <textarea
        v-model="input"
        rows="2"
        placeholder="輸入你的行動（Enter 送出，Shift+Enter 換行）"
        :disabled="pendingInput !== null"
        @keydown="onKeydown"
      />
      <button v-if="pendingInput !== null" type="button" class="stop" @click="stop">停止</button>
      <button v-else type="submit" :disabled="!input.trim() || !gameId">送出</button>
    </form>
  </main>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', sans-serif;
  --bg: #f6f5f2;
  --fg: #1d1d1f;
  --muted: #6b6b70;
  --user: #dfe9f7;
  --ai: #ffffff;
  --border: #d9d7d2;
  --accent: #2f5fd0;
  --danger: #c0392b;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #17171a;
    --fg: #ececee;
    --muted: #9a9aa2;
    --user: #243248;
    --ai: #222226;
    --border: #34343a;
    --accent: #6e93ec;
    --danger: #ec7a6e;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); }
.app { display: flex; flex-direction: column; height: 100dvh; max-width: 760px; margin: 0 auto; padding: 0 16px; }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--border); }
h1 { font-size: 18px; margin: 0; }
.log { flex: 1; overflow-y: auto; padding: 16px 0; display: flex; flex-direction: column; gap: 12px; }
.hint { color: var(--muted); text-align: center; margin-top: 30vh; }
.msg { white-space: pre-wrap; line-height: 1.7; padding: 10px 14px; border-radius: 12px; max-width: 88%; border: 1px solid var(--border); }
.msg.user { align-self: flex-end; background: var(--user); }
.msg.assistant { align-self: flex-start; background: var(--ai); }
.msg.streaming { opacity: 0.85; }
.error { color: var(--danger); display: flex; align-items: center; gap: 8px; margin: 0 0 8px; }
.composer { display: flex; gap: 8px; padding: 12px 0 16px; border-top: 1px solid var(--border); }
textarea { flex: 1; resize: none; font: inherit; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--ai); color: var(--fg); }
button { font: inherit; padding: 8px 16px; border-radius: 10px; border: none; background: var(--accent); color: #fff; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: default; }
button.secondary { background: transparent; color: var(--fg); border: 1px solid var(--border); }
button.stop { background: var(--danger); }
</style>
