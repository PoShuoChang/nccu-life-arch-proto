<script setup>
// 側邊欄同僚與人際面板：顯示交往對象、好朋友、認識的同學，點擊可查看目前近況。
import { ref } from 'vue'

defineProps({
  peers: { type: Array, default: () => [] }
})

const selectedId = ref(null)
const toggle = (id) => {
  selectedId.value = selectedId.value === id ? null : id
}

function relationBadge(peer) {
  if (peer.relation === 'partner') return peer.gender === '女' ? '女友' : '男友'
  if (peer.relation === 'close_friend') return '好朋友'
  return '同學'
}

function nextHint(peer) {
  if (peer.relation === 'partner') return '交往中・會持續出現在劇情裡'
  if (peer.affinity >= 65) return '好感度已達告白門檻'
  if (peer.relation === 'close_friend') return `再 +${65 - peer.affinity} 好感可能觸發告白`
  return `再 +${Math.max(1, 50 - peer.affinity)} 好感成為好朋友`
}
</script>

<template>
  <section class="panel peer-panel">
    <div class="head">
      <div class="eyebrow">人際與同僚</div>
      <span class="count">{{ peers.length }} 人</span>
    </div>

    <p v-if="!peers.length" class="empty">還沒認識同學，隨著事件推進會遇見同屆夥伴。</p>

    <ul v-else class="peer-list">
      <li v-for="p in peers" :key="p.id" :class="['peer-item', p.relation, { open: selectedId === p.id }]">
        <button type="button" class="peer-btn" @click="toggle(p.id)">
          <div class="row">
            <strong class="name">{{ p.name }}</strong>
            <span :class="['badge', p.relation]">{{ relationBadge(p) }}</span>
          </div>
          <div class="meta">
            <span>{{ p.department }}</span>
            <b>好感 {{ p.affinity }}</b>
          </div>
          <div class="bar"><i :style="{ width: `${p.affinity}%` }" /></div>
        </button>

        <div v-if="selectedId === p.id" class="detail">
          <div class="tags">
            <span>{{ p.gender }}</span>
            <span>{{ p.archetypeLabel }}</span>
          </div>
          <p class="status"><b>近況：</b>{{ p.status }}</p>
          <small class="hint">{{ nextHint(p) }}</small>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.peer-panel { padding: 18px; }
.head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.count { font-size: 12px; font-weight: 800; color: #987451; }
.empty { margin: 6px 0 0; font-size: 13px; color: var(--rpl-muted); line-height: 1.5; }
.peer-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
.peer-item {
  border: 1.5px solid #e7d1ae;
  border-radius: 14px;
  background: #fff9e9;
  overflow: hidden;
  transition: border-color 0.15s;
}
.peer-item.partner { border-color: #d96b86; background: #fff2f5; }
.peer-item.close_friend { border-color: #c89f5d; }
.peer-btn {
  width: 100%;
  text-align: left;
  background: transparent;
  border: 0;
  padding: 10px 12px;
  cursor: pointer;
  display: grid;
  gap: 5px;
  color: inherit;
  font: inherit;
}
.row { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.name { font-size: 15px; }
.badge {
  font-size: 11px;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: #f4e5c6;
  color: #8c5a2b;
  white-space: nowrap;
}
.badge.partner { background: #ffd6e0; color: #b52b4f; }
.badge.close_friend { background: #e8f0c8; color: #4d6319; }
.meta { display: flex; justify-content: space-between; font-size: 12px; color: var(--rpl-muted); gap: 6px; }
.meta b { font-family: var(--rpl-number); color: #b5455f; }
.bar { height: 5px; border-radius: 999px; background: rgba(0, 0, 0, 0.08); overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #e09f5a, #d95d7a); }
.detail {
  padding: 0 12px 12px;
  border-top: 1px dashed #e2cda8;
  display: grid;
  gap: 6px;
  font-size: 13px;
}
.tags { display: flex; gap: 6px; margin-top: 8px; }
.tags span { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; background: rgba(0, 0, 0, 0.06); }
.status { margin: 0; line-height: 1.5; color: #4e3b2b; }
.hint { font-size: 11px; color: #8c6a43; }
</style>
