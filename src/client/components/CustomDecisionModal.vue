<script setup>
// 自訂決定的彈窗：最多 280 字。用輸入法選字時按 Enter 不會送出。
import { onMounted, ref } from 'vue'
import Modal from './Modal.vue'

const MAX = 280
const emit = defineEmits(['submit', 'close'])
const text = ref('')
const textarea = ref(null)

function submit() {
  const value = text.value.trim()
  if (value) emit('submit', value)
}
function onKeydown(event) {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) submit()
}
onMounted(() => textarea.value?.focus())
</script>

<template>
  <Modal title="自訂決定" @close="emit('close')">
    <form class="custom" @submit.prevent="submit">
      <label for="custom-decision">想像一下，你會怎麼做？</label>
      <textarea id="custom-decision" ref="textarea" v-model="text" rows="5" :maxlength="MAX" placeholder="讓故事照你的方式發展…" @keydown="onKeydown" />
      <div class="footer"><small>你的決定將由 AI 判斷結果（⌘/Ctrl + Enter 送出）</small><small>{{ text.length }} / {{ MAX }}</small></div>
      <button class="primary center" :disabled="!text.trim()">送出決定 →</button>
    </form>
  </Modal>
</template>

<style scoped>
.custom { display: grid; gap: 10px; }
label { font-size: 14px; font-weight: 700; }
textarea { width: 100%; resize: vertical; }
.footer { display: flex; justify-content: space-between; color: #9c8060; font-size: 11px; }
</style>
