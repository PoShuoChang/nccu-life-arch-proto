<script setup>
// 共用的彈窗：點背景或右上角的 × 關閉，按 Esc 也會關閉。
import { onBeforeUnmount, onMounted } from 'vue'

defineProps({ title: { type: String, required: true }, wide: Boolean })
const emit = defineEmits(['close'])

const onKey = (event) => event.key === 'Escape' && emit('close')
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <section :class="['modal', { wide }]" role="dialog" aria-modal="true" :aria-label="title">
      <div class="modal-tape" />
      <button class="modal-close" type="button" aria-label="關閉" @click="emit('close')">×</button>
      <h2>{{ title }}</h2>
      <slot />
    </section>
  </div>
</template>
