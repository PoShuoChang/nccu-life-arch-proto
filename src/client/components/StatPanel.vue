<script setup>
// 變量面板：顯示可見的變量和這回合的變化。標籤和範圍來自 GET /api/packs/:id。
defineProps({
  variables: { type: Object, required: true }, // { key: { label, min, max } }
  values: { type: Object, default: () => ({}) },
  effects: { type: Object, default: () => ({}) }
})
const percent = (value, def) => {
  if (def.max === null || def.min === null) return 0
  return Math.round(((value - def.min) / (def.max - def.min || 1)) * 100)
}
</script>

<template>
  <section class="panel stat-panel" aria-label="角色狀態">
    <div class="panel-title"><h3>角色狀態</h3><span aria-hidden="true">✦</span></div>
    <div v-for="(def, key) in variables" :key="key" class="stat">
      <span class="stat-label">{{ def.label }}</span>
      <b>
        {{ values[key] ?? '—' }}
        <small v-if="effects[key]" :class="effects[key] > 0 ? 'gain' : 'loss'">{{ effects[key] > 0 ? '+' : '' }}{{ effects[key] }}</small>
      </b>
      <div class="track"><i :style="{ width: `${percent(values[key] ?? 0, def)}%` }" /></div>
    </div>
  </section>
</template>

<style scoped>
.stat-panel { padding: 18px; }
.stat { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; align-items: center; padding: 9px 1px; border-bottom: 1px dashed #dbc5a6; }
.stat:last-child { border-bottom: 0; }
.stat-label { font-size: 13px; color: #795d43; }
.stat b { font-family: var(--rpl-number); font-weight: 900; font-size: 17px; }
.stat small { font-size: 12px; margin-left: 4px; }
.gain { color: var(--rpl-gain); }
.loss { color: var(--rpl-loss); }
.track { grid-column: 1 / 3; height: 6px; }
</style>
