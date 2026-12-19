<script setup>
// 在開始畫面和遊戲畫面之間切換。目前的遊戲記在網址的 hash（#/games/<id>），重新整理後還在。
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { request } from './api.js'
import ChatScreen from './components/ChatScreen.vue'
import GameScreen from './components/GameScreen.vue'
import StartScreen from './components/StartScreen.vue'

const gameId = ref(null)
const pack = ref(null)
const error = ref('')

async function route() {
  error.value = ''
  const match = location.hash.match(/^#\/games\/([\w-]+)$/)
  if (!match) {
    gameId.value = null
    pack.value = null
    return
  }
  try {
    const game = await request(`/api/games/${match[1]}`)
    pack.value = await request(`/api/packs/${game.packId}`)
    gameId.value = game.id
  } catch (e) {
    error.value = `無法開啟遊戲：${e.message}`
    location.hash = ''
  }
}

const open = (id) => (location.hash = `#/games/${id}`)
const home = () => (location.hash = '')

onMounted(() => {
  window.addEventListener('hashchange', route)
  route()
})
onBeforeUnmount(() => window.removeEventListener('hashchange', route))
</script>

<template>
  <main class="shell">
    <header>
      <div class="eyebrow">ROLEPLAY LAB</div>
      <h1>{{ pack?.name ?? 'RolePlayLab' }}</h1>
      <p v-if="!gameId">選一個劇本，寫下你的故事。</p>
    </header>

    <p v-if="error" class="notice alert">{{ error }}</p>
    <StartScreen v-if="!gameId" @open="open" />
    <GameScreen v-else-if="pack?.hasGame" :key="gameId" :game-id="gameId" :pack="pack" @home="home" />
    <ChatScreen v-else :key="gameId" :game-id="gameId" />

    <footer>RolePlayLab</footer>
  </main>
</template>
