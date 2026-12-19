<script setup>
// 選項按鈕。requires 不成立的按鈕停用，並顯示原因；另外有「自訂決定」。
defineProps({
  options: { type: Array, required: true }, // [{ id, label, hint, origin, disabled, reason }]
  disabled: Boolean
})
const emit = defineEmits(['choose', 'custom'])
</script>

<template>
  <section class="panel decision" aria-label="你的決定">
    <div class="panel-title">
      <div>
        <div class="eyebrow">YOUR MOVE</div>
        <h3>你會怎麼做？</h3>
      </div>
    </div>
    <div class="choices">
      <button
        v-for="(o, i) in options"
        :key="o.id"
        class="choice"
        type="button"
        :disabled="disabled || o.disabled"
        @click="emit('choose', o.id)"
      >
        <span class="index">{{ i + 1 }}</span>
        <b>{{ o.label }}<small v-if="o.origin === 'ai'" class="ai-tag">新的想法</small></b>
        <small v-if="o.hint">{{ o.hint }}</small>
        <small v-if="o.disabled" class="unavailable">需要：{{ o.reason }}</small>
      </button>
      <button class="choice custom" type="button" :disabled="disabled" @click="emit('custom')">
        <span class="index">✎</span>
        <b>自訂決定</b>
        <small>寫下你自己的做法，由 AI 判斷結果。</small>
      </button>
    </div>
  </section>
</template>

<style scoped>
.decision { padding: 22px 24px; }
.choices { display: grid; gap: 10px; }
.choice {
  display: grid; grid-template-columns: 30px 1fr; gap: 3px 10px; width: 100%; text-align: left;
  padding: 12px 14px; border: 1.5px solid #dec7a5; border-radius: var(--rpl-option-radius); background: #fffdf6;
  transition: border-color .12s, background .12s, transform .12s;
}
.choice:hover:not(:disabled) { border-color: var(--rpl-brand); background: #fff2d6; transform: translateY(-1px); }
.index { grid-row: span 3; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 10px; background: #f5e7c9; color: #9b5b34; font-family: var(--rpl-number); font-weight: 900; }
.choice b { font-size: 15px; }
.choice small { font-size: 12px; color: #8c735b; line-height: 1.55; }
.ai-tag { margin-left: 8px; padding: 1px 7px; border-radius: 8px; background: var(--rpl-highlight); color: var(--rpl-ink) !important; font-weight: 800; }
.unavailable { color: var(--rpl-alert) !important; font-weight: 700; }
.custom { border-style: dashed; }
</style>
