<script setup>
// 回合結果的蓋章卡：玩家的決定和數值變化。
defineProps({
  resolved: { type: Object, required: true }, // { title, label, custom }
  effects: { type: Object, default: () => ({}) },
  labels: { type: Object, default: () => ({}) } // 變量 id → 顯示名稱
})
const emit = defineEmits(['continue'])
</script>

<template>
  <article class="panel result">
    <div class="stamp" aria-hidden="true">✓</div>
    <div class="eyebrow">這一刻已收進你的故事</div>
    <h3>{{ resolved.title }}</h3>
    <p class="choice">你的決定｜{{ resolved.custom ? '自訂：' : '' }}{{ resolved.label }}</p>
    <ul v-if="Object.keys(effects).length" class="changes">
      <li v-for="(delta, key) in effects" :key="key" :class="delta > 0 ? 'gain' : 'loss'">
        {{ labels[key] ?? key }} <b>{{ delta > 0 ? '+' : '' }}{{ delta }}</b>
      </li>
    </ul>
    <p v-else class="muted small">這次沒有明顯的數值變化。</p>
    <slot />
    <button class="primary" type="button" @click="emit('continue')">繼續 <span>→</span></button>
  </article>
</template>

<style scoped>
.result { position: relative; background: #fff9e9; }
.stamp {
  position: absolute; right: 22px; top: 18px; display: grid; place-items: center; width: 44px; height: 44px;
  border-radius: 50%; background: #e9f0c7; color: #5d6b1f; border: 2px solid #5d6b1f; font-weight: 900; transform: rotate(-12deg);
}
h3 { font-size: 21px; margin: 8px 56px 6px 0; }
.choice { color: #987452; margin: 0 0 4px; font-size: 14px; }
.small { font-size: 13px; }
.primary { margin-top: 16px; }
</style>
