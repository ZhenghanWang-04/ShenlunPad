<template>
  <div class="mat-card" :class="{ compact, plain, editing }">
    <div v-if="!plain" class="mat-head">
      <span class="mat-title">{{ block.title || '材料' }}</span>
      <span class="mat-tools">
        <template v-if="!editing">
          <button class="tbtn" :class="{ on: selKind('hl') }" :disabled="!sel" title="高亮选中文字（Ctrl+H）" @mousedown.prevent @click="emit('mark', 'hl')">高亮</button>
          <button class="tbtn" :class="{ on: selKind('bold') }" :disabled="!sel" title="加粗选中文字（Ctrl+B）" @mousedown.prevent @click="emit('mark', 'bold')"><b>B</b><span>加粗</span></button>
          <button class="tbtn" :class="{ on: selKind('note') }" :disabled="!sel" title="给选中文字加批注（写在右侧批注栏）" @mousedown.prevent @click="addNote">批注</button>
        </template>
        <button class="btn tiny" @mousedown.prevent @click="toggleEdit">{{ editing ? '完成' : '编辑' }}</button>
      </span>
    </div>
    <div v-else class="mat-head-plain">
      <span class="mat-title">题目要求</span>
      <button class="btn tiny ghost" @mousedown.prevent @click="toggleEdit">{{ editing ? '完成' : '修改' }}</button>
    </div>

    <div v-if="!editing" ref="wrapEl" class="mat-body-wrap">
      <div ref="bodyEl" class="mat-body" @mouseup="emitSelection" @keyup="emitSelection">
        <div v-for="(ln, i) in lineViews" :key="i" class="mat-line" :data-start="ln.start">
          <template v-if="ln.segs.length">
            <span
              v-for="(s, j) in ln.segs"
              :key="j"
              :class="s.cls"
              :data-from="s.from"
              :data-to="s.to"
              :data-note="s.noteId || null"
              @click="s.noteId ? onNoteClick(s.noteId) : null"
              @mouseenter="s.noteId ? (hover = s.noteId) : null"
              @mouseleave="hover = null"
              >{{ s.text }}</span
            >
          </template>
          <br v-else />
        </div>
        <div v-if="isBlank" class="mat-blank">（空）</div>
      </div>

      <!-- 右侧批注栏：像 Word 旁注一样按行对齐，连线指回正文 -->
      <div v-if="noteAnns.length" ref="notesEl" class="mat-notes" :style="{ height: notesH + 'px' }">
        <div
          v-for="n in noteAnns"
          :key="n.id"
          :ref="(el) => setNoteEl(n.id, el)"
          class="note-card"
          :class="{ active: activeId === n.id, hover: hover === n.id }"
          :style="{ top: (layout[n.id] || 0) + 'px' }"
          @mouseenter="hover = n.id"
          @mouseleave="hover = null"
        >
          <div class="note-card-h">
            <span class="note-dot"></span>
            <span class="note-lab">批注</span>
            <button class="note-del" title="删除批注" @mousedown.prevent @click="removeNote(n.id)">✕</button>
          </div>
          <textarea
            class="note-edit"
            rows="1"
            :value="n.note"
            placeholder="写批注…"
            spellcheck="false"
            @input="onNoteInput(n.id, $event)"
            @focus="activeId = n.id"
            @blur="onNoteBlur(n)"
          ></textarea>
        </div>
      </div>

      <svg v-if="noteAnns.length && lines.length" class="note-lines" :width="svgW" :height="svgH" :viewBox="`0 0 ${svgW} ${svgH}`">
        <path v-for="l in lines" :key="l.id" :d="l.d" :class="{ active: activeId === l.id || hover === l.id }" />
      </svg>
    </div>

    <textarea v-else ref="editEl" class="mat-edit" :value="text" @input="onEdit" spellcheck="false"></textarea>

    <div v-if="!plain" class="mat-foot">
      <span>{{ bodyLen }} 字</span>
      <span v-if="annos.length">· {{ annos.length }} 处标注</span>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  block: { type: Object, required: true },
  annos: { type: Array, default: () => [] },
  compact: { type: Boolean, default: false },
  plain: { type: Boolean, default: false },
  sel: { type: Object, default: null },
  highlights: { type: Array, default: () => [] },
})
const emit = defineEmits(['update', 'select', 'mark', 'noteAdd', 'noteUpdate', 'noteRemove'])

const editing = ref(false)
const wrapEl = ref(null)
const bodyEl = ref(null)
const notesEl = ref(null)
const editEl = ref(null)
const activeId = ref(null)
const hover = ref(null)

const text = computed(() => (props.block.lines || []).join('\n'))
const isBlank = computed(() => text.value.trim() === '')
const bodyLen = computed(() => text.value.replace(/\s/g, '').length)
const noteAnns = computed(() => props.annos.filter((a) => a.kind === 'note' && !a.orphan))

function selKind(kind) {
  return props.sel && props.sel.kind === kind
}

/** 把标记区间切成不重叠的小段，每段带 class 和绝对偏移 */
const lineViews = computed(() => {
  const all = text.value
  const out = []
  let pos = 0
  for (const raw of all.split('\n')) {
    const start = pos
    const end = pos + raw.length
    const cuts = new Set([start, end])
    for (const a of props.annos) {
      if (a.to <= start || a.from >= end) continue
      cuts.add(Math.max(start, a.from))
      cuts.add(Math.min(end, a.to))
    }
    for (const h of props.highlights) {
      if (!h || h.to <= start || h.from >= end) continue
      cuts.add(Math.max(start, h.from))
      cuts.add(Math.min(end, h.to))
    }
    const pts = [...cuts].sort((x, y) => x - y)
    const segs = []
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      if (b <= a) continue
      const cls = []
      let noteId = null
      for (const an of props.annos) {
        if (an.orphan) continue
        if (!(an.from <= a && an.to >= b)) continue
        if (an.kind === 'hl') cls.push('hl')
        if (an.kind === 'bold') cls.push('bold')
        if (an.kind === 'color') cls.push('c-' + (an.color || '红'))
        if (an.kind === 'note') {
          cls.push('noted')
          noteId = an.id
        }
      }
      // 批改结果的「关联材料」高亮（不存盘，只在批改结果页显示）
      let ghl = false
      let ghlOn = false
      for (const h of props.highlights) {
        if (!h) continue
        if (h.from <= a && h.to >= b) {
          ghl = true
          if (h.active) ghlOn = true
        }
      }
      if (ghl) cls.push('ghl')
      if (ghlOn) cls.push('on')
      segs.push({ text: all.slice(a, b), cls: cls.join(' '), noteId, from: a, to: b })
    }
    out.push({ start, segs })
    pos = end + 1
  }
  return out
})

function toggleEdit() {
  editing.value = !editing.value
  if (editing.value) nextTick(() => editEl.value?.focus())
}

function onEdit(e) {
  emit('update', e.target.value.split('\n'))
}

/* ---------------- 批注 ---------------- */

function addNote() {
  const s = props.sel
  if (!s) return
  emit('noteAdd', {
    blockIndex: s.blockIndex,
    from: s.from,
    to: s.to,
    quote: s.text.slice(0, 60),
    id: Date.now() + Math.random(),
  })
}

function onNoteClick(id) {
  if (editing.value) return
  activeId.value = id
  nextTick(() => focusNote(id))
}

function focusNote(id) {
  const box = noteEls.get(id)
  const ta = box?.querySelector('textarea')
  if (ta) {
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }
}

function onNoteInput(id, e) {
  autoGrow(e.target)
  emit('noteUpdate', { id, note: e.target.value })
  schedule()
}

function onNoteBlur(n) {
  if (activeId.value === n.id) activeId.value = null
  if (!String(n.note || '').trim()) emit('noteRemove', n.id)
}

function removeNote(id) {
  emit('noteRemove', id)
}

function autoGrow(ta) {
  ta.style.height = 'auto'
  ta.style.height = Math.min(110, Math.max(22, ta.scrollHeight)) + 'px'
}

/* 按行对齐的批注气球 + 连线 */
const lines = ref([])
const svgW = ref(0)
const svgH = ref(0)
const layout = ref({})
const notesH = ref(0)
const noteEls = new Map()

function setNoteEl(id, el) {
  if (el) {
    noteEls.set(id, el)
    if (!el.dataset.grown) {
      el.dataset.grown = '1'
      const ta = el.querySelector('textarea')
      if (ta) autoGrow(ta)
    }
  } else {
    noteEls.delete(id)
  }
}

let raf = 0
function schedule() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(measure)
}

function measure() {
  const wrap = wrapEl.value
  const body = bodyEl.value
  if (!wrap || !body) {
    lines.value = []
    return
  }
  const wr = wrap.getBoundingClientRect()
  svgW.value = Math.max(1, wrap.scrollWidth)
  svgH.value = Math.max(1, wrap.scrollHeight)

  const spans = Array.from(body.querySelectorAll('span[data-from]'))
  const items = []
  for (const n of noteAnns.value) {
    const end = Math.max(n.from, n.to - 1)
    let el = null
    for (const s of spans) {
      if (Number(s.dataset.from) <= end && Number(s.dataset.to) > end) {
        el = s
        break
      }
    }
    const box = noteEls.get(n.id)
    if (!el || !box) continue
    const r = el.getBoundingClientRect()
    items.push({
      id: n.id,
      y1: r.top - wr.top + r.height * 0.55,
      x1: r.right - wr.left,
      h: box.offsetHeight || 62,
    })
  }
  items.sort((a, b) => a.y1 - b.y1)

  let prevBottom = -Infinity
  let maxBottom = 0
  for (const it of items) {
    let top = Math.max(4, it.y1 - 16)
    if (top < prevBottom + 6) top = prevBottom + 6
    it.top = top
    prevBottom = top + it.h
    maxBottom = Math.max(maxBottom, prevBottom)
  }

  const nl = notesEl.value ? notesEl.value.getBoundingClientRect().left - wr.left : 0
  const out = []
  for (const it of items) {
    const x2 = nl + 1
    const y2 = it.top + 18
    const dx = Math.max(14, Math.min(40, (x2 - it.x1) * 0.5))
    out.push({
      id: it.id,
      d: `M ${it.x1.toFixed(1)} ${it.y1.toFixed(1)} C ${(it.x1 + dx).toFixed(1)} ${it.y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    })
  }
  lines.value = out
  notesH.value = Math.max(60, Math.ceil(maxBottom + 12))
  const next = {}
  for (const it of items) next[it.id] = Math.round(it.top)
  if (JSON.stringify(next) !== JSON.stringify(layout.value)) layout.value = next
}

watch(
  () => props.annos.map((a) => a.id + ':' + a.kind + ':' + a.from + ':' + a.to + ':' + (a.note || '')).join('|'),
  () =>
    nextTick(() => {
      for (const el of noteEls.values()) {
        const ta = el.querySelector('textarea')
        if (ta) autoGrow(ta)
      }
      schedule()
    }),
)
watch(editing, () => nextTick(schedule))
watch(() => props.block.lines, () => nextTick(schedule))
watch(noteAnns, (v) => {
  if (v.length && pendingFocusId) {
    const id = pendingFocusId
    pendingFocusId = null
    nextTick(() => focusNote(id))
  }
})

let pendingFocusId = null
watch(
  () => props.annos.filter((a) => a.kind === 'note').map((a) => a.id).join(','),
  (ids) => {
    const last = ids.split(',').filter(Boolean).pop()
    if (last && noteAnns.value.length) {
      nextTick(() => {
        schedule()
        focusNote(Number(last))
      })
    }
  },
)

let ro = null
onMounted(() => {
  ro = new ResizeObserver(schedule)
  if (wrapEl.value) ro.observe(wrapEl.value)
  if (notesEl.value) ro.observe(notesEl.value)
  window.addEventListener('resize', schedule)
  nextTick(schedule)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('resize', schedule)
  cancelAnimationFrame(raf)
})

/* ---- 选区偏移：DOM 选区 → 纯文本下标 ---- */

function localOffset(lineEl, node, offset) {
  let total = 0
  const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const tn = walker.currentNode
    if (tn === node) return total + offset
    total += tn.nodeValue.length
  }
  return total
}

function offsetOf(node, offset) {
  if (!bodyEl.value) return 0
  const el = node.nodeType === 1 ? node : node.parentElement
  if (!el) return 0
  const line = el.closest('.mat-line')
  if (!line) return 0
  return Number(line.dataset.start || 0) + localOffset(line, node, offset)
}

function emitSelection() {
  const s = window.getSelection()
  if (!s || s.isCollapsed || !bodyEl.value) return
  const range = s.getRangeAt(0)
  if (!bodyEl.value.contains(range.commonAncestorContainer)) return
  const from = offsetOf(range.startContainer, range.startOffset)
  const to = offsetOf(range.endContainer, range.endOffset)
  if (to <= from) return
  emit('select', { from, to, text: text.value.slice(from, to) })
}
</script>
