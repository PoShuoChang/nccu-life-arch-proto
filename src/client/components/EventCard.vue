<script setup>
// 目前的事件卡：類別圖示、事件標題、這回合的敘事（串流中會直接長出來）。
defineProps({
  event: { type: Object, default: null }, // { title, description, type, category }
  category: { type: Object, default: null }, // { label, icon }
  narrative: { type: String, default: '' },
  streaming: Boolean,
  stageLabel: { type: String, default: '' }
})
const TYPE_LABEL = { milestone: '大時間點', advanced: '特殊事件', random: '隨機事件', main: '日常事件', free: '日常' }
</script>

<template>
  <article class="panel story" :aria-busy="streaming">
    <div class="art" aria-hidden="true">
      <img v-if="category?.icon" :src="category.icon" alt="" />
      <span v-else>✿</span>
    </div>
    <div class="copy">
      <div class="event-tag">
        <span v-if="category">{{ category.label }}</span>
        <span v-if="event">{{ TYPE_LABEL[event.type] ?? '' }}</span>
        <em>{{ stageLabel }}</em>
      </div>
      <h3 v-if="event">{{ event.title }}</h3>
      <p :class="['narrative', { streaming }]">{{ narrative }}</p>
    </div>
  </article>
</template>

<style scoped>
.story { display: grid; grid-template-columns: 132px 1fr; gap: 20px; background: #fff9e9; }
.art { width: 132px; height: 132px; display: grid; place-items: center; border: 1.5px solid #e7d1ae; border-radius: 24px; background: #fff0ca; }
.art img { width: 100%; height: 100%; object-fit: contain; padding: 14px; }
.art span { font-size: 48px; color: var(--rpl-brand); }
.copy { min-width: 0; }
.event-tag { display: flex; align-items: center; gap: 8px; color: #987451; font-size: 12px; font-weight: 800; }
.event-tag span { padding: 3px 8px; background: #f4e5c6; border-radius: 7px; color: #a15732; }
.event-tag em { margin-left: auto; font-style: normal; color: #ac7d38; }
h3 { font-size: 22px; line-height: 1.4; margin: 10px 0 8px; }
@media (max-width: 640px) {
  .story { grid-template-columns: 1fr; }
  .art { width: 88px; height: 88px; }
}
</style>
