<script setup>
// 結局卡：評級、衍生分數、最終數值、稱號。
defineProps({
  ending: { type: Object, required: true }, // { label, score, titles }
  values: { type: Object, default: () => ({}) },
  labels: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['home'])
</script>

<template>
  <article class="panel graduation">
    <div class="eyebrow">THE END</div>
    <div class="score">{{ ending.score }}<small>分</small></div>
    <h3>{{ ending.label }}</h3>
    <ul class="final">
      <li v-for="(value, key) in values" :key="key">{{ labels[key] ?? key }} <b>{{ value }}</b></li>
    </ul>
    <div v-if="ending.titles.length" class="titles">
      <span v-for="t in ending.titles" :key="t.id">🏅 {{ t.label }}</span>
    </div>
    <button class="primary center" type="button" @click="emit('home')">回到開始畫面</button>
  </article>
</template>

<style scoped>
.graduation { text-align: center; background: #fff3cf; }
.score { font-family: var(--rpl-number); font-weight: 900; font-size: 72px; line-height: 1.1; margin-top: 10px; color: var(--rpl-brand); }
.score small { font-size: 20px; margin-left: 4px; }
h3 { font-size: 24px; margin: 4px 0 12px; }
.final { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px; padding: 0; list-style: none; font-size: 13px; }
.final b { font-family: var(--rpl-number); }
.titles { display: grid; gap: 8px; margin: 14px 0; }
.titles span { padding: 9px 12px; background: #fff9e9; border-radius: 12px; font-size: 14px; font-weight: 700; }
</style>
