<script setup>
import { ref, onMounted } from 'vue'

const status = ref('Connecting...')

onMounted(async () => {
  try {
    const response = await fetch('/api/health')

    if (!response.ok) {
      throw new Error('Backend unavailable')
    }

    const data = await response.json()
    status.value = data.message
  } catch {
    status.value = 'Connection failed'
  }
})
</script>

<template>
  <main>
    <h1>Mimesis</h1>
    <p>Frontend: Vue is running</p>
    <p>Backend: {{ status }}</p>
  </main>
</template>