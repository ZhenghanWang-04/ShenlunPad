<template>
  <div class="grade-report">
    <header class="gr-head">
      <div class="gr-head-l">
        <div class="gr-kicker">AI 批改 · {{ title }}</div>
        <div class="gr-score">
          <b>{{ fmtScore(attempt.score) }}</b><span>/ {{ fullScore || attempt.fullScore }} 分</span>
          <em v-if="result.tier" class="gr-tier-tag">{{ result.tier.level }}</em>
          <em v-else class="gr-time">{{ fmtTime(attempt.at) }}</em>
        </div>
      </div>
      <div class="gr-acts">
        <button class="btn tiny" :disabled="grading" @click="$emit('regrade')">{{ grading ? '批改中…' : '重新批改' }}</button>
        <button class="btn tiny primary" @click="$emit('back')">返回作答</button>
      </div>
    </header>

    <div v-if="attempts.length > 1" class="gr-hist">
      <span class="gr-hist-t">历史记录（最近 {{ attempts.length }} 次）</span>
      <button
        v-for="(a, k) in attempts"
        :key="a.id"
        class="gr-hist-btn"
        :class="{ on: k === attemptIndex }"
        :title="fmtTime(a.at)"
        @click="$emit('pick', k)"
      >
        第 {{ attempts.length - k }} 次 · {{ fmtScore(a.score) }} 分
      </button>
    </div>

    <!-- 1. 用户自己写的答案 -->
    <section class="gr-sec">
      <h3>我的作答</h3>
      <div class="gr-answer">{{ attempt.content }}</div>
      <p class="gr-meta">{{ attempt.chars }} 字 · {{ fmtTime(attempt.at) }}</p>
    </section>

    <!-- 评分细则（本题固定的采分点清单，可展开查看） -->
    <section v-if="rubricPoints.length" class="gr-sec gr-rubric">
      <details>
        <summary class="gr-rub-sum">
          <h3>评分细则 <span class="gr-hint">本题固定采分点 {{ rubricPoints.length }} 条 · 合计 {{ fmtScore(rubricSum) }} 分</span></h3>
        </summary>
        <ol class="rub-list">
          <li v-for="p in rubricPoints" :key="p.id" class="rub">
            <span class="rub-sc">{{ fmtScore(p.score) }} 分</span>
            <span class="rub-body">
              <span class="rub-req">{{ p.requirement }}</span>
              <span v-if="p.keyword" class="rub-kw">关键词「{{ p.keyword }}」</span>
            </span>
          </li>
        </ol>
      </details>
    </section>

    <!-- 2. 得分点分析（小题才有） -->
    <section v-if="!result.tier" class="gr-sec">
      <h3>得分点分析</h3>
      <div v-if="points.length" class="pt-list">
        <div v-for="(p, i) in points" :key="i" class="pt">
          <div class="pt-h">{{ i + 1 }}. 得分：<b>+{{ fmtScore(p.score) }}</b></div>
          <div class="kv"><span class="k">作答原句</span><span class="v">{{ p.quote }}</span></div>
          <div class="kv"><span class="k">得分关键词</span><span class="v kw">「{{ p.keyword }}」</span></div>
          <div class="kv">
            <span class="k">批改结果</span>
            <span class="v">{{ p.comment }}<em class="pt-sc">+{{ fmtScore(p.score) }}分</em></span>
          </div>
        </div>
      </div>
      <p v-else class="gr-empty">这次作答没有命中标准答案里的得分点。</p>
    </section>

    <!-- 3. 丢分点分析 -->
    <section v-if="losses.length" class="gr-sec">
      <h3>丢分点分析 <span class="gr-hint">点一条，左侧材料会高亮对应段落</span></h3>
      <div class="loss-list">
        <button
          v-for="(l, i) in losses"
          :key="i"
          class="loss"
          :class="{ on: i === activeLoss }"
          @click="$emit('locate', i)"
        >
          <span class="loss-n">{{ i + 1 }}.</span>
          <span class="loss-b">
            <span class="loss-row"><b>改进意见</b>{{ l.advice }}</span>
            <span class="loss-row ref">
              <b>关联材料</b>
              <span class="ref-tag">【{{ l.material }}第{{ l.paragraph }}段】</span>
              <span class="ref-q">：“{{ l.quote }}”</span>
            </span>
          </span>
        </button>
      </div>
    </section>

    <!-- 4. 整体评价 -->
    <section v-if="result.summary" class="gr-sec">
      <h3>整体评价</h3>
      <p class="gr-summary">{{ result.summary }}</p>
    </section>

    <!-- 5. 大作文分档 -->
    <section v-if="result.tier" class="gr-sec">
      <h3>大作文分档</h3>
      <div class="gr-tier">
        <b>{{ result.tier.level }}</b>
        <span>{{ fmtScore(result.tier.score) }} 分</span>
      </div>
      <p v-if="result.tier.reasons" class="gr-summary">{{ result.tier.reasons }}</p>
    </section>

    <!-- 6. 示范作答（标准答案） -->
    <section class="gr-sec">
      <h3>示范作答 <span class="gr-hint">来自答案本的标准答案</span></h3>
      <pre class="gr-std">{{ standardAnswer }}</pre>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  attempt: { type: Object, required: true },
  attempts: { type: Array, default: () => [] },
  attemptIndex: { type: Number, default: 0 },
  title: { type: String, default: '' },
  standardAnswer: { type: String, default: '' },
  fullScore: { type: Number, default: 0 },
  activeLoss: { type: Number, default: -1 },
  grading: { type: Boolean, default: false },
  rubric: { type: Object, default: null },
})
defineEmits(['back', 'pick', 'locate', 'regrade'])

const result = computed(() => props.attempt?.result || {})
const points = computed(() => result.value.points || [])
const losses = computed(() => result.value.losses || [])
const rubricPoints = computed(() => {
  const r = props.rubric
  return r && r.kind === 'sub' && Array.isArray(r.points) ? r.points : []
})
const rubricSum = computed(() => rubricPoints.value.reduce((s, p) => s + (Number(p.score) || 0), 0))

function fmtScore(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
</script>
