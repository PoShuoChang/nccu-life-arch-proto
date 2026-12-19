<script setup>
// 故事紀錄：過去每一回合的決定、敘事和數值變化。
import Modal from './Modal.vue'

defineProps({
  messages: { type: Array, required: true },
  labels: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['close'])
</script>

<template>
  <Modal title="故事紀錄" wide @close="emit('close')">
    <ol class="log">
      <template v-for="m in messages" :key="m.id">
        <li v-if="m.role === 'assistant'">
          <p v-if="m.resolved" class="decision">
            <b>{{ m.resolved.title }}</b>｜{{ m.resolved.custom ? '自訂：' : '' }}{{ m.resolved.label }}
          </p>
          <p v-else class="decision"><b>開場</b></p>
          <p class="narrative">{{ m.content }}</p>
          <ul v-if="m.effects && Object.keys(m.effects).length" class="changes">
            <li v-for="(delta, key) in m.effects" :key="key" :class="delta > 0 ? 'gain' : 'loss'">
              {{ labels[key] ?? key }} <b>{{ delta > 0 ? '+' : '' }}{{ delta }}</b>
            </li>
          </ul>
        </li>
      </template>
    </ol>
  </Modal>
</template>

<style scoped>
.log { display: grid; gap: 14px; margin: 0; padding: 0 0 0 20px; }
.log li { padding-bottom: 14px; border-bottom: 1px dashed #e2ceb0; }
.decision { margin: 0 0 6px; font-size: 13px; color: #987452; }
.narrative { font-size: 14px; }
</style>
