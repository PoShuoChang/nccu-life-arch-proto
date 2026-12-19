<script setup>
// 階段進度：目前在第幾個階段，以及這個階段的一般事件進度。
import { computed } from 'vue'

const props = defineProps({
  stages: { type: Array, required: true }, // [{ id, label, eventsBefore }]
  timeline: { type: Object, default: null } // { stageIndex, count, label, eventsBefore }
})

const total = computed(() => props.stages.reduce((sum, s) => sum + s.eventsBefore, 0))
const done = computed(() => {
  if (!props.timeline) return 0
  return props.stages.slice(0, props.timeline.stageIndex).reduce((sum, s) => sum + s.eventsBefore, 0) + props.timeline.count
})
</script>

<template>
  <section class="panel journey" aria-label="進度">
    <div class="meta">
      <span>{{ timeline?.label ?? stages[0]?.label }}</span>
      <b>{{ done }} / {{ total }} 個事件</b>
    </div>
    <div class="track"><i :style="{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }" /></div>
    <ol class="stages">
      <li v-for="(s, i) in stages" :key="s.id" :class="{ current: timeline && i === timeline.stageIndex, past: timeline && i < timeline.stageIndex }">
        {{ s.label }}
      </li>
    </ol>
  </section>
</template>

<style scoped>
.journey { padding: 14px 20px 12px; background: #fff9e9; }
.meta { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 8px; }
.meta span { font-weight: 800; }
.meta b { color: #95603c; }
.track { height: 10px; }
.stages { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; font-size: 12px; }
.stages li { padding: 3px 9px; border-radius: 9px; background: #f4e5c6; color: #a18a71; }
.stages li.past { color: #7e5b3e; }
.stages li.current { background: var(--rpl-highlight); color: var(--rpl-ink); font-weight: 800; border: 1.5px solid var(--rpl-ink); }
</style>
