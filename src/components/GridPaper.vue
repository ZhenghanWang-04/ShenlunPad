<template>
  <div class="paper" :style="{ '--cell': cellSize + 'px', '--cols': cols }">
    <div class="paper-head">
      <span v-if="pageCount > 1" class="pager">
        <button class="btn tiny" :disabled="page === 0" @click="gotoPage(page - 1)">‹</button>
        <span class="page-no">第 {{ page + 1 }} / {{ pageCount }} 页</span>
        <button class="btn tiny" :disabled="page >= pageCount - 1" @click="gotoPage(page + 1)">›</button>
      </span>

      <span class="paper-count" style="margin-left:auto" :class="{ over: used > chars }">
        正文 {{ bodyCells }} 字 · 占 {{ used }}/{{ chars }} 格 · {{ usedRows }}/{{ rows }} 行
      </span>
    </div>

    <div ref="wrapEl" class="paper-body" @mousedown="onGridMouseDown">
      <div ref="canvasEl" class="grid-canvas">
        <div
          v-for="(line, li) in pageRows"
          :key="page + '-' + li"
          class="grid-row"
          :class="{ 'row-over': pageStart + li >= rows }"
        >
          <span
            v-for="(t, ti) in line.tokens"
            :key="ti"
            class="cell tok"
            :class="{ wide: t.width === 2, sel: isSelected(t), squeeze: t.squeeze }"
            :style="{
              width: cellSize * t.width + 'px',
              fontSize: t.squeeze ? Math.max(9, Math.floor((cellSize * 0.94) / t.text.length)) + 'px' : null,
            }"
            >{{ t.text }}</span
          >
          <span
            v-for="n in cols - line.cells"
            :key="'e' + n"
            class="cell empty"
            :style="{ width: cellSize + 'px' }"
          ></span>
        </div>

        <div
          v-if="caret && !hasSel"
          class="caret"
          :style="{ left: caret.x + 'px', top: caret.y + 'px', width: cellSize + 'px', height: cellSize + 'px' }"
        ></div>

        <textarea ref="taEl" class="sink" spellcheck="false" autocomplete="off"></textarea>
      </div>
    </div>

    <div class="paper-foot">
      <span v-if="justFull" class="warn">已写满 {{ chars }} 字</span>
      <span v-if="overflowed" class="warn">超出格子，多出的已被截掉</span>
      <span v-if="!focused" class="tip">点方格开始写</span>
      <span v-else class="tip">{{ page + 1 }} / {{ pageCount }} 页 · 一格一字，写完自动跳格</span>
      <span class="grow"></span>
      <span
        v-if="!canGrade"
        class="tip nostd"
        title="这道题还没有标准答案：可以点「粘贴答案」手动粘贴，或点左侧「导入答案本」解析答案 PDF"
      >无标准答案</span>
      <button
        v-if="!canGrade"
        class="btn tiny paste-ans-btn"
        title="自己复制一份标准答案粘贴进来（只存本机，保存在这道题下）"
        @mousedown.prevent
        @click="emit('paste-answer')"
      >粘贴答案</button>
      <button
        v-if="historyCount"
        class="btn tiny hist-btn"
        title="查看历史批改记录（最近 3 次）"
        @mousedown.prevent
        @click="emit('history')"
      >
        历史 {{ historyCount }}
      </button>
      <button
        class="btn tiny grade-btn"
        :disabled="!hasText || !canGrade || grading"
        :title="gradeTitle"
        @mousedown.prevent
        @click="emit('grade')"
      >
        {{ grading ? '批改中…' : '批改' }}
      </button>
      <button
        class="btn tiny copy-btn"
        :disabled="!hasText"
        :title="hasText ? '把整篇答案复制到剪贴板，去别的平台提交批改' : '还没写内容'"
        @mousedown.prevent
        @click="copyAnswer"
      >
        {{ copied ? '已复制' : '复制' }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { layout, cellCount } from '../lib/grid.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  title: { type: String, default: '' },
  cols: { type: Number, default: 25 },
  chars: { type: Number, default: 1000 },
  indent: { type: Number, default: 2 },
  rowsPerPage: { type: Number, default: 26 },
  canGrade: { type: Boolean, default: false },
  grading: { type: Boolean, default: false },
  historyCount: { type: Number, default: 0 },
})

const emit = defineEmits(['update:modelValue', 'grade', 'history', 'paste-answer'])

const wrapEl = ref(null)
const canvasEl = ref(null)
const taEl = ref(null)
const cellSize = ref(30)
const composing = ref(false)
const focused = ref(false)
const justFull = ref(false)
const overflowed = ref(false)
const caret = ref(null)
const page = ref(0)
const selRange = ref({ start: 0, end: 0 })
const copied = ref(false)
let copyTimer = 0
let dragAnchor = { start: 0, end: 0 }
let dragOn = false

const rows = computed(() => Math.max(1, Math.ceil(props.chars / props.cols)))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value / props.rowsPerPage)))
const pageStart = computed(() => page.value * props.rowsPerPage)

const hasSel = computed(() => selRange.value.end > selRange.value.start)
const hasText = computed(() => props.modelValue.trim().length > 0)
const gradeTitle = computed(() =>
  !props.canGrade
    ? '这道题还没有标准答案：先点左侧「导入答案本」解析它的答案 PDF'
    : !hasText.value
      ? '还没写答案'
      : '按标准答案 AI 批改',
)
const used = computed(() => cellCount(props.modelValue))

/** 某个字块是否落在选区里（用于把选中的格子刷底色） */
function isSelected(t) {
  return t.end > selRange.value.start && t.start < selRange.value.end
}
const usedRows = computed(() => Math.max(1, view.value.lines.length))
const bodyCells = computed(() => cellCount(props.modelValue.replace(/[　\s]/g, '')))

const view = computed(() => {
  const r = layout(props.modelValue, { cols: props.cols })
  return {
    lines: r.lines.map((l) => ({
      tokens: l.tokens,
      cells: l.tokens.reduce((a, t) => a + t.width, 0),
      start: l.start,
      end: l.end,
    })),
  }
})

/** 当前页要画的 26 行（不足补空行） */
const pageRows = computed(() => {
  const out = []
  const total = Math.min(props.rowsPerPage, rows.value - pageStart.value)
  for (let i = 0; i < total; i++) {
    const line = view.value.lines[pageStart.value + i]
    out.push(line || { tokens: [], cells: 0 })
  }
  return out
})

/* ---------------- 尺寸 ---------------- */

let ro = null
function measure() {
  const el = wrapEl.value
  if (!el) return
  const cs = getComputedStyle(el)
  const usable = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
  if (usable > 0) {
    const next = Math.max(20, Math.floor(usable / props.cols))
    if (next !== cellSize.value) {
      cellSize.value = next
      nextTick(syncCaret)
    }
  }
}

onMounted(() => {
  const ta = taEl.value
  ta.value = props.modelValue
  measure()
  ro = new ResizeObserver(measure)
  ro.observe(wrapEl.value)

  ta.addEventListener('input', onInput)
  ta.addEventListener('compositionstart', onCompositionStart)
  ta.addEventListener('compositionend', onCompositionEnd)
  ta.addEventListener('keydown', onKeydown)
  ta.addEventListener('keyup', syncCaret)
  ta.addEventListener('click', syncCaret)
  ta.addEventListener('select', syncCaret)
  ta.addEventListener('focus', () => {
    focused.value = true
    syncCaret()
  })
  ta.addEventListener('blur', () => {
    focused.value = false
    caret.value = null
  })

  setTimeout(() => {
    ta.focus()
    const end = ta.value.length
    ta.setSelectionRange(end, end)
    syncCaret()
  }, 60)
})

onUnmounted(() => {
  if (ro) ro.disconnect()
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  clearTimeout(copyTimer)
})

watch(
  () => props.modelValue,
  (v) => {
    const ta = taEl.value
    if (!ta) return
    if (ta.value !== v) ta.value = v
    nextTick(syncCaret)
  },
)
watch(() => props.cols, () => nextTick(measure))

/* ---------------- 光标与分页 ---------------- */

function offsetToPos(offset) {
  const lines = view.value.lines
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.tokens.length === 0) {
      if (offset <= l.start) return { row: i, col: 0 }
      continue
    }
    if (offset <= l.start) return { row: i, col: 0 }
    if (offset <= l.end) {
      let c = 0
      for (const t of l.tokens) {
        if (offset <= t.start) return { row: i, col: c }
        if (offset <= t.end) return { row: i, col: c + t.width }
        c += t.width
      }
      return { row: i, col: c }
    }
  }
  const last = lines.length - 1
  if (last < 0) return { row: 0, col: 0 }
  return { row: last, col: lines[last].tokens.reduce((a, t) => a + t.width, 0) }
}

function posToOffset(row, col) {
  const lines = view.value.lines
  if (lines.length === 0) return 0
  const r = Math.min(Math.max(0, row), lines.length - 1)
  const l = lines[r]
  if (l.tokens.length === 0) return l.start
  let c = 0
  for (const t of l.tokens) {
    if (col < c + t.width) return t.start
    c += t.width
  }
  return l.end
}

function syncCaret() {
  const ta = taEl.value
  if (!ta) return
  selRange.value = { start: ta.selectionStart, end: ta.selectionEnd }
  if (document.activeElement !== ta) {
    caret.value = null
    return
  }
  const pos = offsetToPos(ta.selectionStart)
  const targetPage = Math.min(pageCount.value - 1, Math.floor(pos.row / props.rowsPerPage))
  if (targetPage !== page.value) page.value = targetPage

  const localRow = pos.row - page.value * props.rowsPerPage
  caret.value = { x: pos.col * cellSize.value, y: localRow * cellSize.value }
  ta.style.left = pos.col * cellSize.value + 'px'
  ta.style.top = localRow * cellSize.value + 'px'
}

function gotoPage(p) {
  page.value = Math.max(0, Math.min(pageCount.value - 1, p))
  nextTick(() => {
    // 翻页后把光标放到该页第一个空格
    const ta = taEl.value
    let off = 0
    const first = view.value.lines[pageStart.value]
    if (first) off = first.start
    ta.focus()
    ta.setSelectionRange(off, off)
    syncCaret()
  })
}

/** 第 row 行第 col 列那一格「后面」的偏移（拖选到这一格末尾用） */
function posToOffsetEnd(row, col) {
  const lines = view.value.lines
  if (lines.length === 0) return 0
  const r = Math.min(Math.max(0, row), lines.length - 1)
  const l = lines[r]
  if (l.tokens.length === 0) return l.end
  let c = 0
  for (const t of l.tokens) {
    if (col < c + t.width) return t.end
    c += t.width
  }
  return l.end
}

/** 鼠标位置 → 当前页的 (行, 列) */
function cellAt(clientX, clientY) {
  // 以格纸画布（.grid-canvas）为原点：.paper-body 有 padding，用它的 rect 会把列算偏一格、选不到第一列
  const el = canvasEl.value || wrapEl.value
  const rect = el.getBoundingClientRect()
  const x = clientX - rect.left
  const y = clientY - rect.top
  const localRow = Math.max(0, Math.min(props.rowsPerPage - 1, Math.floor(y / cellSize.value)))
  const col = Math.max(0, Math.min(props.cols - 1, Math.floor(x / cellSize.value)))
  return { row: pageStart.value + localRow, col }
}

function onGridMouseDown(e) {
  if (e.button !== 0) return
  const el = wrapEl.value
  if (!el) return
  e.preventDefault()
  const ta = taEl.value
  ta.focus()
  const { row, col } = cellAt(e.clientX, e.clientY)
  dragAnchor = { start: posToOffset(row, col), end: posToOffsetEnd(row, col) }
  dragOn = true
  ta.setSelectionRange(dragAnchor.start, dragAnchor.start)
  syncCaret()
  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragEnd)
}

function onDragMove(e) {
  if (!dragOn || !taEl.value) return
  const ta = taEl.value
  const { row, col } = cellAt(e.clientX, e.clientY)
  const curStart = posToOffset(row, col)
  const curEnd = posToOffsetEnd(row, col)
  // 按格子整体选：往右拖选到当前格末尾，往回拖从当前格开头选到按下格末尾（首尾格都含）
  let a
  let b
  if (curStart >= dragAnchor.end) {
    a = dragAnchor.start
    b = curEnd
  } else if (curEnd <= dragAnchor.start) {
    a = curStart
    b = dragAnchor.end
  } else {
    a = dragAnchor.start
    b = dragAnchor.end
  }
  ta.setSelectionRange(a, b)
  syncCaret()
}

function onDragEnd() {
  dragOn = false
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  syncCaret()
}

/* ---------------- 输入 ---------------- */

function commit(value, caretPos) {
  let v = value
  let pos = Number.isFinite(caretPos) ? caretPos : value.length

  const map = { ',': '，', '.': '。', ';': '；', ':': '：', '?': '？', '!': '！' }
  if (v.length === props.modelValue.length + 1 && pos > 0) {
    const ch = v[pos - 1]
    const prev = v[pos - 2] || ''
    const next = v[pos] || ''
    // 序号「1.」里的点号不转成句号：数字后、且后面不是数字时保留半角点
    const numberingDot = ch === '.' && prev >= '0' && prev <= '9' && !(next >= '0' && next <= '9')
    if (map[ch] && !numberingDot) v = v.slice(0, pos - 1) + map[ch] + v.slice(pos)
  }

  const cells = cellCount(v)
  if (cells > props.chars) {
    let cut = v
    while (cut.length > 0 && cellCount(cut) > props.chars) cut = cut.slice(0, -1)
    v = cut
    pos = Math.min(pos, v.length)
    overflowed.value = true
    setTimeout(() => (overflowed.value = false), 1200)
  } else if (cells === props.chars && cellCount(props.modelValue) < props.chars) {
    justFull.value = true
    setTimeout(() => (justFull.value = false), 1400)
  }

  const ta = taEl.value
  if (ta.value !== v) ta.value = v
  ta.setSelectionRange(pos, pos)
  if (v !== props.modelValue) emit('update:modelValue', v)
  nextTick(syncCaret)
}

function onInput(e) {
  if (e.isComposing || composing.value) return
  commit(e.target.value, e.target.selectionStart)
}

function onCompositionStart() {
  composing.value = true
}
function onCompositionEnd(e) {
  composing.value = false
  const ta = e.target
  queueMicrotask(() => commit(ta.value, ta.selectionStart))
}

function onKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
    e.preventDefault()
    const ta = taEl.value
    if (ta && ta.value.length) ta.setSelectionRange(0, ta.value.length)
    syncCaret()
    return
  }
  if (e.isComposing || composing.value || e.keyCode === 229) return

  if (e.key === 'Enter') {
    e.preventDefault()
    const ta = taEl.value
    const pos = ta.selectionStart
    const indent = '　'.repeat(Math.max(0, props.indent))
    const next = ta.value.slice(0, pos) + '\n' + indent + ta.value.slice(ta.selectionEnd)
    commit(next, pos + 1 + indent.length)
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    const ta = taEl.value
    const pos = ta.selectionStart + 1
    ta.setSelectionRange(pos, pos)
    syncCaret()
    return
  }
  setTimeout(syncCaret, 0)
}

/** 复制整篇答案到系统剪贴板 */
async function copyAnswer() {
  const text = props.modelValue
  if (!text.trim()) return
  let ok = false
  try {
    if (window.api?.copyText) {
      ok = await window.api.copyText(text)
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) return
  copied.value = true
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => (copied.value = false), 1200)
}

defineExpose({ focus: () => taEl.value?.focus() })
</script>
