<script setup>
// 結局卡：評級、衍生分數、畢業去向、最終數值、稱號、同屆同學畢業去向攀比榜。
defineProps({
  ending: { type: Object, required: true }, // { label, score, titles, destination?, peerEndings? }
  values: { type: Object, default: () => ({}) },
  labels: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['home'])

function relationTag(p) {
  if (p.relation === 'partner') return p.gender === '女' ? '女友' : '男友'
  if (p.relation === 'close_friend') return '好朋友'
  if (p.relation === 'acquaintance') return '同學'
  return '同屆'
}

function diffClass(peerScore, myScore) {
  if (peerScore - myScore >= 15) return 'higher'
  if (myScore - peerScore >= 15) return 'lower'
  return 'even'
}
</script>

<template>
  <article class="panel graduation">
    <div class="eyebrow">THE END</div>
    <div class="score">{{ ending.score }}<small>分</small></div>
    <h3>{{ ending.label }}</h3>

    <div v-if="ending.destination" class="destination">
      <div class="dest-tag">你的畢業去向<template v-if="ending.destination.tier">・{{ ending.destination.tier }}</template></div>
      <div class="dest-title">{{ ending.destination.title }}</div>
      <p v-if="ending.destination.detail" class="dest-detail">{{ ending.destination.detail }}</p>
    </div>

    <ul class="final">
      <li v-for="(value, key) in values" :key="key">{{ labels[key] ?? key }} <b>{{ value }}</b></li>
    </ul>
    <div v-if="ending.titles.length" class="titles">
      <span v-for="t in ending.titles" :key="t.id">{{ t.label }}</span>
    </div>

    <section v-if="ending.peerEndings?.length" class="peer-board">
      <div class="board-head">同屆同學的畢業去向（攀比榜）</div>
      <ul class="peer-endings">
        <li v-for="p in ending.peerEndings" :key="p.id" :class="['peer-row', { partner: p.relation === 'partner' }]">
          <div class="peer-top">
            <span class="who">
              <em class="rel">{{ relationTag(p) }}</em>
              <strong>{{ p.name }}</strong>
              <small>{{ p.department }}</small>
            </span>
            <span class="peer-score">{{ p.score }} 分</span>
          </div>
          <div class="peer-dest">{{ p.destination?.title ?? p.endingLabel }}</div>
          <div class="peer-foot">
            <span class="arch">{{ p.archetypeLabel }}</span>
            <span :class="['cmp', diffClass(p.score, ending.score)]">{{ p.comparison }}</span>
          </div>
        </li>
      </ul>
    </section>

    <button class="primary center" type="button" @click="emit('home')">回到開始畫面</button>
  </article>
</template>

<style scoped>
.graduation { text-align: center; background: #fff3cf; }
.score { font-family: var(--rpl-number); font-weight: 900; font-size: 72px; line-height: 1.1; margin-top: 10px; color: var(--rpl-brand); }
.score small { font-size: 20px; margin-left: 4px; }
h3 { font-size: 24px; margin: 4px 0 12px; }
.destination {
  margin: 14px auto 16px;
  padding: 14px 18px;
  background: #fff9e9;
  border: 1.5px solid #e7d1ae;
  border-radius: 16px;
}
.dest-tag { font-size: 12px; font-weight: 800; color: #987451; letter-spacing: 0.04em; }
.dest-title { font-size: 20px; font-weight: 900; color: var(--rpl-brand); margin: 6px 0 4px; }
.dest-detail { margin: 0; font-size: 14px; line-height: 1.6; color: #5b4634; }
.final { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px; padding: 0; list-style: none; font-size: 13px; }
.final b { font-family: var(--rpl-number); }
.titles { display: grid; gap: 8px; margin: 14px 0; }
.titles span { padding: 9px 12px; background: #fff9e9; border-radius: 12px; font-size: 14px; font-weight: 700; }

.peer-board {
  margin: 18px 0 20px;
  padding: 16px;
  background: #fff9e9;
  border: 1.5px solid #e7d1ae;
  border-radius: 18px;
  text-align: left;
}
.board-head { font-size: 14px; font-weight: 900; color: #7e4c24; margin-bottom: 12px; text-align: center; }
.peer-endings { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
.peer-row {
  padding: 11px 14px;
  background: #ffffff;
  border: 1px solid #ead8b8;
  border-radius: 12px;
  display: grid;
  gap: 5px;
}
.peer-row.partner { border-color: #df7d97; background: #fff5f8; }
.peer-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.who { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.rel { font-style: normal; font-size: 11px; font-weight: 800; padding: 2px 6px; border-radius: 999px; background: #f4e5c6; color: #7e4c24; }
.peer-row.partner .rel { background: #ffd6e0; color: #b52b4f; }
.who small { color: var(--rpl-muted); font-size: 12px; }
.peer-score { font-family: var(--rpl-number); font-weight: 900; font-size: 14px; color: var(--rpl-brand); white-space: nowrap; }
.peer-dest { font-size: 15px; font-weight: 800; color: #2d241d; }
.peer-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; }
.arch { color: var(--rpl-muted); }
.cmp { font-weight: 800; padding: 2px 8px; border-radius: 999px; }
.cmp.higher { background: #fde2df; color: #b53224; }
.cmp.lower { background: #e2f2d5; color: #366a1c; }
.cmp.even { background: #f3e9d2; color: #7d5b2d; }
</style>
