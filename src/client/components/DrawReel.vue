<script setup>
// 抽事件的轉盤動畫：圖示轉一圈後停在抽中的類別上。偏好減少動態時直接跳過。
import { onMounted, ref } from 'vue'

const props = defineProps({
  categories: { type: Array, required: true }, // [{ id, label, icon }]
  target: { type: String, default: null }
})
const emit = defineEmits(['done'])

const TILE = 189
const GAP = 26
const reel = ref(null)
const phase = ref('spin') // spin → reveal → place
const index = Math.max(0, props.categories.findIndex((c) => c.id === props.target))
const tiles = [...props.categories, ...props.categories, ...props.categories]
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

onMounted(async () => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !props.categories.length) {
    emit('done')
    return
  }
  const step = TILE + GAP
  const center = (260 - TILE) / 2
  const el = reel.value
  el.style.transform = `translateY(${center}px)`
  await wait(30)
  el.style.transition = 'transform 1500ms cubic-bezier(.16,.68,.23,1)'
  el.style.transform = `translateY(${-(props.categories.length + index) * step + center + 170}px)`
  await wait(1500)
  el.style.transition = 'transform 420ms cubic-bezier(.65,0,.35,1)'
  el.style.transform = `translateY(${-(props.categories.length * 2 + index) * step + center}px)`
  await wait(420)
  phase.value = 'reveal'
  await wait(1000)
  phase.value = 'place'
  await wait(520)
  emit('done')
})
</script>

<template>
  <div :class="['draw', phase]" role="status" aria-live="polite">
    <div class="content">
      <span class="kicker">NEXT EVENT</span>
      <div class="window">
        <div ref="reel" class="reel">
          <div v-for="(c, i) in tiles" :key="i" class="tile"><img v-if="c.icon" :src="c.icon" alt="" /></div>
        </div>
      </div>
      <div class="highlight" />
      <p class="label">{{ categories[index]?.label }}</p>
      <span class="caption">下一頁日常，正在揭曉…</span>
    </div>
  </div>
</template>

<style scoped>
.draw { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; overflow: hidden; background: #fff5ddf5; }
.content { position: relative; z-index: 1; display: grid; justify-items: center; width: 100%; transition: opacity 520ms var(--rpl-exit), transform 520ms var(--rpl-exit); }
.kicker { color: var(--rpl-brand); font-size: 13px; font-weight: 900; letter-spacing: .16em; }
.window { height: 260px; width: 230px; margin: 26px 0 13px; overflow: hidden; mask-image: linear-gradient(transparent, #000 16%, #000 84%, transparent); }
.reel { display: grid; justify-items: center; gap: 26px; will-change: transform; }
.tile { width: 189px; height: 189px; display: grid; place-items: center; }
.tile img { width: 160px; height: 160px; object-fit: contain; }
.highlight { position: absolute; z-index: -1; left: 50%; top: calc(50% + 10px); width: 360px; height: 360px; border-radius: 50%; background: var(--rpl-highlight); transform: translate(-50%, -50%) scale(0); transition: transform 340ms var(--rpl-enter); }
.label { opacity: 0; font-size: 25px; font-weight: 900; margin: 6px 0 5px; transition: opacity 240ms 400ms var(--rpl-enter); }
.caption { color: #987c62; font-size: 13px; }
.reveal .highlight, .place .highlight { transform: translate(-50%, -50%) scale(1); }
.reveal .label, .place .label { opacity: 1; }
.place .content { opacity: 0; transform: translateY(60px) scale(.68); }
</style>
