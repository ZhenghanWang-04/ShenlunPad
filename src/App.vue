<template>
  <div class="app">
    <header class="titlebar">
      <div class="tb-title">
        {{ fileName || '未命名' }}<em v-if="dirty">· 未保存</em>
      </div>
      <div class="tb-btns">
        <button class="winbtn" title="最小化" @click="minWin">—</button>
        <button class="winbtn" :title="isMax ? '还原' : '最大化'" @click="toggleMax">
          <span v-if="isMax" class="glyph">❐</span><span v-else class="glyph">□</span>
        </button>
        <button class="winbtn close" title="关闭" @click="closeWin">✕</button>
      </div>
    </header>

    <div class="shell">
      <aside class="rail">
        <button class="railbtn" title="打开" @click="openFile">
          <svg viewBox="0 0 24 24"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2h9A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>
        </button>
        <button class="railbtn" title="保存 (Ctrl+S)" @click="saveFile">
          <svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v6h7V4"/><path d="M8 20v-6h8v6"/></svg>
        </button>
        <div class="rail-sep"></div>
        <button class="railbtn" title="便签草稿（Ctrl+N）" :class="{ on: scratchOpen }" @click="toggleScratch()">
          <svg viewBox="0 0 24 24"><path d="M5 4h14v11l-5 5H5z"/><path d="M19 15h-5v5"/></svg>
        </button>
        <button class="railbtn" title="导入题本 PDF" @click="importPdf">
          <svg viewBox="0 0 24 24"><path d="M12 3v10"/><path d="M8 9l4 4 4-4"/><path d="M4 16v3h16v-3"/></svg>
        </button>
        <button class="railbtn" title="导入答案本 PDF（给当前题本配标准答案）" @click="importAnswers">
          <svg viewBox="0 0 24 24"><path d="M6 3.5h9l4 4v13H6z"/><path d="M9.5 13.2l2.2 2.2 4-4.4"/></svg>
        </button>
        <button class="railbtn" title="新建题目" @click="askGrid = { title: '', chars: 200, prompt: '' }">
          <svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
        </button>
        <div class="rail-sep"></div>
        <button class="railbtn" title="批注列表" :class="{ on: drawerOpen }" @click="drawerOpen = !drawerOpen">
          <svg viewBox="0 0 24 24"><path d="M4 5h16v10H9l-5 4z"/></svg>
        </button>
        <div class="rail-spacer"></div>
        <button class="railbtn" title="目录（钉住/取消钉住）" :class="{ on: navOpen }" @click="togglePin()">
          <svg viewBox="0 0 24 24"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h10"/></svg>
        </button>
        <button class="railbtn" title="设置" @click="settingsOpen = true">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9"/></svg>
        </button>
      </aside>

      <main class="body">
      <!-- 最左：目录（默认收起成窄条，悬停浮层展开，可钉住） -->
      <div class="nav-dock" :class="{ pinned: navOpen, open: navOpen || navHover }" @mouseenter="onNavEnter" @mouseleave="onNavLeave">
        <div v-if="!navOpen" class="nav-strip" title="目录（鼠标移上来展开）">
          <svg viewBox="0 0 24 24"><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h10" /></svg>
          <span>目录</span>
        </div>
        <nav v-if="navOpen || navHover" class="booknav" :class="{ fly: !navOpen }">
          <div class="nav-head">
            <span class="nav-title">目录</span>
            <button class="btn tiny ghost" :title="navOpen ? '取消钉住' : '钉住目录'" @click.stop="togglePin()">{{ navOpen ? '收起' : '钉住' }}</button>
          </div>
          <div class="nav-list">
            <template v-if="library.length">
              <div class="tree">
                <template v-for="b in library" :key="'b' + b.id">
                  <div class="tree-row" :class="{ on: b.id === currentBookId }">
                    <button class="tree-caret" :title="isOpen(b.id) ? '收起' : '展开'" @click.stop="toggleBook(b)">{{ isOpen(b.id) ? '▾' : '▸' }}</button>
                    <svg class="tree-folder" viewBox="0 0 24 24"><path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" /></svg>
                    <button class="tree-name" :title="b.name" @click="openBook(b.id)">{{ b.name }}</button>
                    <span class="tree-meta">{{ b.questions }}</span>
                    <button class="tree-del" title="从题本库移除" @click.stop="removeBook(b.id)">✕</button>
                  </div>
                  <template v-if="isOpen(b.id)">
                    <template v-for="(g, gi) in outlineGroups(b)" :key="'g' + b.id + gi">
                      <div v-if="g.section" class="nav-sec">{{ g.section }}</div>
                      <button
                        v-for="it in g.items"
                        :key="'q' + b.id + it.i"
                        class="nav-item child"
                        :class="{ on: b.id === currentBookId && it.i === activeQ }"
                        :title="it.title"
                        @click="openQuestion(b, it)"
                      >
                        {{ it.title }}
                      </button>
                    </template>
                  </template>
                </template>
              </div>
            </template>
            <template v-else>
              <template v-if="questions.length">
                <template v-for="(sec, si) in sections" :key="'s' + si">
                  <div v-if="sec.name" class="nav-sec">{{ sec.name }}</div>
                  <button
                    v-for="qi in sec.items"
                    :key="'n' + qi"
                    class="nav-item"
                    :class="{ on: qi === activeQ }"
                    :title="questions[qi]?.grid.title"
                    @click="gotoQuestion(qi)"
                  >
                    {{ shortTitle(questions[qi]?.grid.title, qi) }}
                  </button>
                </template>
              </template>
            </template>
            <p v-if="!library.length && !questions.length" class="empty-tip small">还没有题本<br />点左侧「导入」选一本 PDF</p>
          </div>
        </nav>
      </div>

      <!-- 左：当前题的材料 -->
      <section class="pane pane-mat mat-sheet" :style="{ flex: `${matRatio} 1 0%` }">
        <div class="pane-scroll">
          <MaterialPane
            v-for="m in currentMaterials"
            :key="'m' + m.index"
            :block="m.block"
            :annos="annosOf(m.index)"
            :compact="true"
            :sel="selFor(m.index)"
            :highlights="marksFor(m.index)"
            @update="(lines) => onTextUpdate(m.index, lines)"
            @select="(s) => selectInBlock(s, m.index)"
            @mark="(kind) => mark(kind)"
            @note-add="addNote"
            @note-update="updateNote"
            @note-remove="removeNote"
          />
          <p v-if="!currentMaterials.length" class="empty-tip mat-empty">
            本题还没有材料。<br />点左侧「导入题本」解析 PDF，<br />或点左侧「＋」手写一道。
          </p>
        </div>
      </section>

      <div class="splitter" :class="{ on: dragging }" title="拖动调节材料栏宽度" @mousedown.prevent="startDrag"></div>

      <!-- 右：题目 + 格纸 -->
      <section class="pane pane-ans" :style="{ flex: `${100 - matRatio} 1 0%` }">
        <div v-if="viewMode === 'grade' && reportAttempt" class="pane-scroll ans-scroll grade-scroll">
          <GradeReport
            :attempt="reportAttempt"
            :attempts="currentGrades"
            :attempt-index="reportIdx"
            :title="current?.grid?.title || ''"
            :standard-answer="currentAnswer?.standardAnswer || ''"
            :full-score="currentAnswer?.fullScore || reportAttempt.fullScore || 0"
            :rubric="currentAnswer?.rubric || null"
            :active-loss="activeLoss"
            :grading="grading"
            @back="backToWrite"
            @pick="selectAttempt"
            @locate="focusLoss"
            @regrade="grade"
          />
        </div>
        <div v-else class="pane-scroll ans-scroll">
          <template v-if="current">
            <div class="q-head">
              <MaterialPane
                v-if="current.prompt"
                :block="current.prompt.block"
                :annos="annosOf(current.prompt.index)"
                :compact="true"
                :plain="true"
                :sel="selFor(current.prompt.index)"
                @update="(lines) => onTextUpdate(current.prompt.index, lines)"
                @select="(s) => selectInBlock(s, current.prompt.index)"
                @mark="(kind) => mark(kind)"
                @note-add="addNote"
                @note-update="updateNote"
                @note-remove="removeNote"
              />
              <div v-else class="q-empty">（这道题没有题目要求）</div>
            </div>

            <GridPaper
              :model-value="current.grid.block.lines.join('\n')"
              :title="current.grid.title"
              :cols="current.grid.attrs.cols"
              :chars="current.grid.attrs.chars"
              :indent="current.grid.attrs.indent"
              :can-grade="canGrade"
              :grading="grading"
              :history-count="currentGrades.length"
              @update:model-value="(v) => onGridUpdate(current.grid.index, v)"
              @grade="grade"
              @history="openHistory"
              @paste-answer="openAnswerEditor"
            />
          </template>
          <p v-else class="empty-tip">还没有题目。<br />点左侧「导入题本」解析 PDF，或点左侧「＋」手写一道。</p>
        </div>
      </section>

          </main>
    </div>

    <footer class="statusbar">
      <span>{{ questions.length }} 道题</span>
      <span>{{ totalCells }} 字</span>

      <span class="grow"></span>
      <button v-if="notes.length" class="btn tiny" @click="drawerOpen = !drawerOpen">批注 {{ notes.length }}</button>
      <span v-if="toast" class="toast">{{ toast }}</span>
    </footer>

    <!-- 便签草稿 -->
    <aside v-if="scratchOpen" class="scratch" :style="scratchStyle">
      <div class="scratch-head" title="按住拖动" @mousedown="startScratchDrag">
        <span>便签</span>
        <span class="grow"></span>
        <button class="btn tiny ghost" title="收起" @click="scratchOpen = false">✕</button>
      </div>
      <textarea
        ref="scratchEl"
        v-model="scratch"
        spellcheck="false"
        autocomplete="off"
      ></textarea>
      <div class="scratch-foot">
        <span class="hint">{{ scratch.length }} 字</span>
        <span class="grow"></span>
        <button class="btn tiny" @click="scratch = ''">清空</button>
        <button class="btn tiny primary" @click="pushScratchToGrid">转入格纸</button>
      </div>
    </aside>

    <!-- 批注抽屉 -->
    <transition name="drawer">
      <aside v-if="drawerOpen" class="anno-drawer">
        <div class="pane-head">
          <span>批注 {{ notes.length }}</span>
          <button class="btn tiny" @click="drawerOpen = false">收起</button>
        </div>
        <div class="anno-list">
          <div v-for="a in notes" :key="a.id" class="anno-item">
            <div class="anno-q">“{{ a.quote }}”</div>
            <div class="anno-n">{{ a.note }}</div>
            <button class="btn tiny ghost" @click="removeAnno(a.id)">删除</button>
          </div>
        </div>
      </aside>
    </transition>

    <!-- 新题目 -->
    <div v-if="askGrid" class="modal-mask" @click.self="askGrid = null">
      <div class="modal">
        <div class="modal-t">新题目</div>
        <label class="field">
          <span>题号</span>
          <input v-model="askGrid.title" placeholder="第一题 / 大作文" />
        </label>
        <label class="field">
          <span>字数</span>
          <input v-model.number="askGrid.chars" type="number" min="25" step="25" />
        </label>
        <div class="presets">
          <button v-for="n in [100, 150, 200, 250, 300, 400, 1000]" :key="n" class="chip" @click="askGrid.chars = n">
            {{ n }}
          </button>
        </div>
        <textarea v-model="askGrid.prompt" rows="4" placeholder="粘贴题目要求（可留空）"></textarea>
        <div class="modal-a">
          <button class="btn" @click="askGrid = null">取消</button>
          <button class="btn primary" @click="commitGrid">创建</button>
        </div>
      </div>
    </div>

    <!-- 设置 -->
    <div v-if="settingsOpen" class="modal-mask" @click.self="settingsOpen = false">
      <div class="modal">
        <div class="modal-t">设置 · AI 解析</div>
        <p class="modal-note">
          导入题本 / 答案本时先用 DeepSeek OCR 识别 PDF，再整理成「题目 / 要求 / 材料 / 字数」（这里选导入用模型）；
          AI 批改固定用 deepseek-flash（思考强度 high）。Key 只存在本机。
        </p>
        <label class="field">
          <span>API Key</span>
          <input v-model="keyInput" type="password" :placeholder="keyHint" autocomplete="off" />
        </label>
        <label class="field">
          <span>模型</span>
          <select v-model="modelInput" class="sel wide">
            <option value="deepseek-chat">deepseek-chat（导入默认）</option>
            <option value="deepseek-flash">deepseek-flash</option>
            <option value="deepseek-v4-pro">deepseek-v4-pro</option>
          </select>
        </label>
        <div class="modal-a">
          <button class="btn" @click="settingsOpen = false">取消</button>
          <button class="btn primary" @click="saveSettings">保存</button>
        </div>
      </div>
    </div>

    <!-- 单题标准答案：手动粘贴 -->
    <div v-if="answerEditor" class="modal-mask" @click.self="answerEditor = null">
      <div class="modal wide">
        <div class="modal-t">粘贴本题标准答案</div>
        <p class="modal-note">
          {{ current?.grid?.title || '当前题目' }} · 只保存在本机答案库；保存后本题就能批改（第一次批改会按这份答案生成评分细则）。
        </p>
        <label class="field">
          <span>满分</span>
          <input v-model.number="answerEditor.fullScore" type="number" min="1" max="100" placeholder="如 20" />
        </label>
        <label class="field col">
          <span>标准答案（必填）</span>
          <textarea v-model="answerEditor.standardAnswer" rows="11" placeholder="把标准答案粘贴到这里（分条复制也行，保持原样即可）"></textarea>
        </label>
        <label class="field col">
          <span>解析 / 材料逻辑（可留空，批改时作参考）</span>
          <textarea v-model="answerEditor.analysis" rows="4" placeholder="有机构解析可以一并粘贴，没有就留空"></textarea>
        </label>
        <div class="modal-a">
          <button class="btn" @click="answerEditor = null">取消</button>
          <button class="btn primary" :disabled="savingAnswer" @click="saveManualAnswer">{{ savingAnswer ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <!-- 导入失败 -->
    <div v-if="importError" class="modal-mask" @click.self="importError = ''">
      <div class="modal">
        <div class="modal-t">导入失败</div>
        <p class="modal-note err">{{ importError }}</p>
        <div class="modal-a">
          <button class="btn primary" @click="importError = ''">知道了</button>
        </div>
      </div>
    </div>

    <!-- 导入进度 -->
    <div v-if="importing" class="modal-mask">
      <div class="modal">
        <div class="modal-t">{{ importing.kind === 'answer' ? '正在解析答案本' : '正在解析题本' }}</div>
        <p class="modal-note">{{ importing.name }}</p>
        <div class="progress">
          <div class="bar" :style="{ width: progressPct + '%' }"></div>
        </div>
        <p class="modal-note">{{ progressText }}</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { parseDoc, serializeDoc, questionsToBlocks } from './lib/doc.js'
import { cellCount } from './lib/grid.js'
import MaterialPane from './components/MaterialPane.vue'
import GridPaper from './components/GridPaper.vue'
import GradeReport from './components/GradeReport.vue'

const colors = ['红', '蓝', '绿', '橙', '紫', '黑']
const colorPick = ref('红')

const blocks = ref([])
const annos = ref([])
const sel = ref(null)
const activeQ = ref(0)
const fileName = ref('')
const filePath = ref('')
const currentBookId = ref('')
const dirty = ref(false)
const toast = ref('')
const drawerOpen = ref(false)
const navOpen = ref(false) // 目录：钉住（占位）模式
const navHover = ref(false) // 目录：悬停浮层展开
const openBooks = ref({}) // 题本库里各题本的展开状态 id -> bool
const outlineCache = ref({}) // 旧题本缺 outline 时补读出来的目录
const askGrid = ref(null)
const answerEditor = ref(null)
const savingAnswer = ref(false)

/* 批改：标准答案库 + 批改记录 */
const viewMode = ref('write') // 'write' 作答页 | 'grade' 批改结果页（替代右侧方格区）
const answersDoc = ref(null) // answers/<bookId>.json：{ items: { 题号: { standardAnswer, fullScore, ... } } }
const gradesDoc = ref({ items: {} }) // grades/<bookId>.json：每道题最近 3 次作答与批改结果
const grading = ref(false)
const reportIdx = ref(0)
const activeLoss = ref(-1)

const scratchOpen = ref(false)
const scratch = ref(localStorage.getItem('shenlun.scratch') || '')
const scratchEl = ref(null)

/* 便签：自由拖动 + 记住位置 */
const SCRATCH_W = 330
const SCRATCH_H = 310
const scratchPos = ref(null)
try {
  const p = JSON.parse(localStorage.getItem('shenlun.scratchPos') || 'null')
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) scratchPos.value = { x: p.x, y: p.y }
} catch {
  scratchPos.value = null
}

function clampScratch(x, y) {
  return {
    x: Math.max(4, Math.min(x, window.innerWidth - SCRATCH_W - 4)),
    y: Math.max(40, Math.min(y, window.innerHeight - SCRATCH_H - 4)),
  }
}

const scratchStyle = computed(() => {
  if (!scratchPos.value) return null
  const c = clampScratch(scratchPos.value.x, scratchPos.value.y)
  return { left: c.x + 'px', top: c.y + 'px', right: 'auto', bottom: 'auto' }
})

let scratchDrag = null
function startScratchDrag(e) {
  if (e.button !== 0) return
  if (e.target.closest('button')) return
  const el = e.currentTarget.closest('.scratch')
  if (!el) return
  const r = el.getBoundingClientRect()
  scratchDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top }
  scratchPos.value = { x: r.left, y: r.top }
  e.preventDefault()
  window.addEventListener('mousemove', onScratchDragMove)
  window.addEventListener('mouseup', endScratchDrag)
  document.body.style.userSelect = 'none'
}
function onScratchDragMove(e) {
  if (!scratchDrag) return
  scratchPos.value = clampScratch(e.clientX - scratchDrag.dx, e.clientY - scratchDrag.dy)
}
function endScratchDrag() {
  scratchDrag = null
  window.removeEventListener('mousemove', onScratchDragMove)
  window.removeEventListener('mouseup', endScratchDrag)
  document.body.style.userSelect = ''
  if (scratchPos.value) {
    const c = clampScratch(scratchPos.value.x, scratchPos.value.y)
    scratchPos.value = c
    localStorage.setItem('shenlun.scratchPos', JSON.stringify(c))
  }
}
const isMax = ref(false)
watch(scratch, (v) => localStorage.setItem('shenlun.scratch', v))

/* 材料栏宽度（百分比，可拖分隔条调节） */
const matRatio = ref(Number(localStorage.getItem('shenlun.matRatio')) || 50)
const dragging = ref(false)
watch(matRatio, (v) => localStorage.setItem('shenlun.matRatio', String(Math.round(v))))

function startDrag(e) {
  dragging.value = true
  let raf = 0
  let lastX = e.clientX
  const apply = () => {
    raf = 0
    const mat = document.querySelector('.pane-mat')
    const ans = document.querySelector('.pane-ans')
    if (!mat || !ans) return
    const r = mat.getBoundingClientRect()
    const total = r.width + ans.getBoundingClientRect().width
    const pct = ((lastX - r.left) / total) * 100
    matRatio.value = Math.min(72, Math.max(30, Math.round(pct)))
  }
  const move = (ev) => {
    lastX = ev.clientX
    if (!raf) raf = requestAnimationFrame(apply)
  }
  const up = () => {
    dragging.value = false
    if (raf) cancelAnimationFrame(raf)
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
  }
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

function syncMax() {
  window.api?.winIsMax?.().then((m) => (isMax.value = Boolean(m)))
}

function minWin() {
  window.api?.winMinimize?.()
}

async function toggleMax() {
  const m = await window.api?.winToggleMax?.()
  isMax.value = Boolean(m)
}

function closeWin() {
  window.api?.winClose?.()
}

/* ---------- 便签 → 格纸 ---------- */

function pushScratchToGrid() {
  const q = current.value
  if (!q) return flash('先导入或新建一道题')

  const el = scratchEl.value
  let text = scratch.value
  if (el && el.selectionEnd > el.selectionStart) text = el.value.slice(el.selectionStart, el.selectionEnd)
  text = String(text).split(String.fromCharCode(13)).join('').trim()
  if (!text) return flash('便签是空的')

  const NL = String.fromCharCode(10)
  const prev = q.grid.block.lines.join(NL)
  const merged = prev ? prev + NL + text : text
  const cap = Number(q.grid.attrs.chars) || 0
  const add = cellCount(text)
  if (cap && cellCount(merged) > cap) {
    return flash('格纸放不下：已有 ' + cellCount(prev) + ' 格，再加 ' + add + ' 格会超')
  }

  onGridUpdate(q.grid.index, merged)
  flash('已转入 ' + add + ' 格')
}

function nearestIndex(text, quote, prefer) {
  if (!quote) return -1
  let best = -1
  let bestDist = Infinity
  let i = text.indexOf(quote)
  while (i >= 0) {
    const d = Math.abs(i - prefer)
    if (d < bestDist) {
      bestDist = d
      best = i
    }
    i = text.indexOf(quote, i + 1)
  }
  return best
}

function onGridUpdate(i, value) {
  const lines = value.length ? value.split('\n') : []
  blocks.value = blocks.value.map((b, idx) => (idx === i ? { ...b, lines } : b))
  touch()
}

/* ---------------- 题目/材料派生与通用工具 ---------------- */

/** 由块列表推导题目：section → material* → prompt → grid */
const questions = computed(() => {
  const out = []
  let pendingPrompt = null
  let lastGrid = -1
  let section = ''
  const list = blocks.value

  list.forEach((b, index) => {
    if (b.type === 'section') {
      section = b.title || ''
    } else if (b.type === 'prompt') {
      pendingPrompt = { block: b, index }
    } else if (b.type === 'grid') {
      const stop = pendingPrompt ? pendingPrompt.index : index
      const materials = []
      for (let k = lastGrid + 1; k < stop; k++) {
        if (list[k].type === 'material') materials.push({ block: list[k], index: k })
      }
      out.push({
        grid: { block: b, index, title: b.title, attrs: b.attrs },
        prompt: pendingPrompt,
        materials,
        section,
      })
      pendingPrompt = null
      lastGrid = index
    }
  })
  return out
})

const current = computed(() => questions.value[activeQ.value] || questions.value[0] || null)
const currentMaterials = computed(() => current.value?.materials || [])

const currentAnswer = computed(() => {
  const items = answersDoc.value?.items || {}
  return items[String(activeQ.value)] || items[activeQ.value] || null
})
const currentGrades = computed(() => {
  const items = gradesDoc.value?.items || {}
  return items[String(activeQ.value)] || items[activeQ.value] || []
})
const reportAttempt = computed(() => currentGrades.value[reportIdx.value] || currentGrades.value[0] || null)
const canGrade = computed(() => Boolean(currentAnswer.value?.standardAnswer))

/* ---------------- 批改结果 ↔ 材料高亮 ---------------- */

/** 在材料原文里找 quote（先精确，再忽略空白/引号差异，再按前半句放宽） */
function matchQuoteIn(text, quote) {
  const q = String(quote || '')
    .trim()
    .replace(/^[“"「『]+/, '')
    .replace(/[”"」』]+$/, '')
  if (!q) return null
  let at = text.indexOf(q)
  if (at >= 0) return { from: at, to: at + q.length }
  const esc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const chars = [...q].filter((c) => !/\s/.test(c))
  if (!chars.length) return null
  const re = new RegExp(chars.map(esc).join('\\s*'))
  const m = text.match(re)
  if (m && m.index != null) return { from: m.index, to: m.index + m[0].length }
  // 放宽：取前半句（到第一个标点）做非贪婪匹配，覆盖模型摘抄略有出入的情况
  const head = q.split(/[，。；：！？,.;:!?]/)[0].trim()
  if (head.length >= 6) {
    const hc = [...head].filter((c) => !/\s/.test(c))
    const re2 = new RegExp(hc.map(esc).join('[^。；！？]*'))
    const m2 = text.match(re2)
    if (m2 && m2.index != null) {
      const len = Math.min(text.length - m2.index, Math.max(q.length, m2[0].length))
      return { from: m2.index, to: m2.index + len }
    }
  }
  return null
}

/** 丢分点里的「材料X第N段 + 原句」→ 左侧材料块里的高亮区间 */
function locateLoss(loss) {
  const mats = currentMaterials.value
  if (!mats.length || !loss) return null
  const noOf = (v) => {
    const m = String(v || '').match(/(\d+)/)
    return m ? Number(m[1]) : -1
  }
  const want = noOf(loss.material)
  const ordered = want >= 0 ? [...mats].sort((a, b) => (noOf(a.block.title) === want ? 0 : 1) - (noOf(b.block.title) === want ? 0 : 1)) : mats
  for (const m of ordered) {
    const lines = m.block.lines || []
    const text = lines.join('\n')
    const paras = []
    let off = 0
    for (const ln of lines) {
      if (String(ln).trim()) paras.push({ start: off, end: off + ln.length })
      off += ln.length + 1
    }
    const pIdx = (Number(loss.paragraph) || 0) - 1
    if (pIdx >= 0 && pIdx < paras.length) {
      const r = paras[pIdx]
      const hit = matchQuoteIn(text.slice(r.start, r.end), loss.quote)
      if (hit) return { blockIndex: m.index, from: r.start + hit.from, to: r.start + hit.to }
    }
    const hit = matchQuoteIn(text, loss.quote)
    if (hit) return { blockIndex: m.index, from: hit.from, to: hit.to }
  }
  return null
}

const gradeMarks = computed(() => {
  if (viewMode.value !== 'grade' || !reportAttempt.value) return []
  const losses = reportAttempt.value?.result?.losses || []
  const out = []
  losses.forEach((l, j) => {
    const loc = locateLoss(l)
    if (loc) out.push({ ...loc, loss: j, active: j === activeLoss.value })
  })
  return out
})

function marksFor(blockIndex) {
  return gradeMarks.value.filter((h) => h.blockIndex === blockIndex).map((h) => ({ from: h.from, to: h.to, active: h.active }))
}

function focusLoss(j) {
  activeLoss.value = j
  nextTick(() => {
    setTimeout(() => {
      const el = document.querySelector('.mat-body .ghl.on')
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 60)
  })
}

/** 目录按 section 分组 */
const sections = computed(() => {
  const map = new Map()
  questions.value.forEach((q, i) => {
    const name = q.section || ''
    if (!map.has(name)) map.set(name, [])
    map.get(name).push(i)
  })
  return [...map.entries()].map(([name, items]) => ({ name, items }))
})

const notes = computed(() => annos.value.filter((a) => a.kind === 'note'))

const totalCells = computed(() =>
  blocks.value.filter((b) => b.type === 'grid').reduce((s, b) => s + cellCount(b.lines.join('\n')), 0),
)

const selKind = computed(() => {
  const s = sel.value
  if (!s) return ''
  const hit = annos.value.filter((a) => a.blockIndex === s.blockIndex && a.from <= s.from && a.to >= s.to)
  if (hit.some((a) => a.kind === 'bold')) return 'bold'
  if (hit.some((a) => a.kind === 'hl')) return 'hl'
  if (hit.some((a) => a.kind === 'note')) return 'note'
  return ''
})

function selFor(blockIndex) {
  const s = sel.value
  if (!s || s.blockIndex !== blockIndex) return null
  return { ...s, kind: selKind.value }
}

function annosOf(i) {
  return annos.value.filter((a) => a.blockIndex === i && !a.orphan)
}

function shortTitle(t, i) {
  const s = String(t || `第${i + 1}题`)
  return s.length > 10 ? s.slice(0, 10) : s
}

function pageCountOf(q) {
  const chars = q.grid.attrs.chars || 200
  const rows = Math.max(1, Math.ceil(chars / (q.grid.attrs.cols || 25)))
  return Math.max(1, Math.ceil(rows / 26))
}

function gotoQuestion(i) {
  activeQ.value = i
}

async function loadLibrary() {
  const api = window.api
  if (!api?.listBooks) return
  library.value = await api.listBooks()
}

const importing = ref(null)
const importError = ref('')
const progressPct = ref(0)
const settingsOpen = ref(false)
const keyInput = ref('')
const keyHint = ref('sk-…')
const modelInput = ref('deepseek-chat')
const pendingPdf = ref(null)

const progressText = computed(() => {
  const p = importing.value
  if (!p) return ''
  if (p.stage === 'ocr') return p.total ? `OCR 识别完成（${p.total} 页），正在拆分…` : 'OCR 识别 PDF 中…（整本上传，约 10–30 秒）'
  if (p.stage === 'extract') return `本地抽取文字 ${p.done}/${p.total} 页`
  if (p.stage === 'ai') return `${p.kind === 'answer' ? '整理' : '解析'} ${p.done}/${p.total} 题` + (p.title ? ` · ${p.title}` : '')
  if (p.stage === 'rule') return `切分第 ${p.done + 1}/${p.total} 题：${p.title || ''}`
  return '整理完成'
})
let ready = false
function touch() {
  if (ready) dirty.value = true
}
function toggleScratch() {
  scratchOpen.value = !scratchOpen.value
  if (scratchOpen.value) {
    if (scratchPos.value) scratchPos.value = clampScratch(scratchPos.value.x, scratchPos.value.y)
    nextTick(() => scratchEl.value?.focus())
  }
}

function flash(msg) {
  toast.value = msg
  setTimeout(() => (toast.value = ''), 2000)
}

function onTextUpdate(i, lines) {
  const prev = (blocks.value[i]?.lines || []).join('\n')
  const next = lines.join('\n')
  blocks.value = blocks.value.map((b, idx) => (idx === i ? { ...b, lines } : b))
  if (prev !== next) reanchor(i, next)
  touch()
}

function reanchor(blockIndex, text) {
  annos.value = annos.value.map((a) => {
    if (a.blockIndex !== blockIndex) return a
    if (text.slice(a.from, a.to) === a.quote) return a
    const at = nearestIndex(text, a.quote, a.from)
    if (at < 0) return { ...a, orphan: true }
    return { ...a, from: at, to: at + a.quote.length, orphan: false }
  })
}

function onKey(e) {
  if (!e.ctrlKey && !e.metaKey) return
  const k = e.key.toLowerCase()
  if (k === 's') {
    e.preventDefault()
    saveFile()
    return
  }
  if (k === 'n') {
    e.preventDefault()
    toggleScratch()
    return
  }
  if (k !== 'b' && k !== 'h') return
  const t = e.target
  // 焦点在输入框里（材料编辑/批注/便签/弹窗）时不拦截，别干扰正常编辑
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return
  e.preventDefault()
  mark(k === 'b' ? 'bold' : 'hl')
}

onMounted(async () => {
  blocks.value = parseDoc(START)
  window.addEventListener('keydown', onKey)
  await loadLibrary()
  let autoOpened = false
  window.api?.onAutoImport?.((p) => {
    autoOpened = true
    runImport({ filePath: p.filePath, name: String(p.filePath).split(/[\\/]/).pop() })
  })
  nextTick(() => {
    ready = true
  })
  isMax.value = Boolean(await window.api?.winIsMax?.())
  window.addEventListener('resize', syncMax)
  if (window.api?.getSettings) {
    const s = await window.api.getSettings()
    modelInput.value = s.model || 'deepseek-chat'
    keyHint.value = s.hasKey ? `已保存 ${s.masked}` : 'sk-…'
  }
  // 普通启动（没带 PDF）时恢复上次打开的那本
  setTimeout(() => {
    if (!autoOpened && !importing.value && library.value.length) {
      autoOpened = true
      const last = localStorage.getItem('shenlun.lastBook')
      const pick = last && library.value.some((b) => b.id === last) ? last : library.value[0].id
      openBook(pick)
    }
  }, 500)
})
onUnmounted(() => window.removeEventListener('keydown', onKey))

const START = `:::material 材料
点左侧「导入题本」，选一本机构题本 PDF，会自动建好目录、材料和每道题的格纸。
也可以点「编辑」自己粘贴材料，再点左侧「＋」手写一道。
:::

:::prompt 第一题
请结合材料，概括当前基层治理中存在的主要问题。要求：全面、准确、有条理，不超过 200 字。
:::

:::grid cols=25 chars=200 第一题
:::
`

/* ---------------- 标注 ---------------- */

function mark(kind) {
  const s = sel.value
  if (!s) return flash('先在材料里选中文字')
  annos.value = [
    ...annos.value,
    {
      id: Date.now() + Math.random(),
      blockIndex: s.blockIndex,
      from: s.from,
      to: s.to,
      quote: s.text.slice(0, 60),
      kind,
      color: kind === 'color' ? colorPick.value : undefined,
    },
  ]
  touch()
  flash(kind === 'hl' ? '已高亮' : kind === 'bold' ? '已加粗' : `已上色：${colorPick.value}`)
}

function selectInBlock(s, blockIndex) {
  sel.value = { ...s, blockIndex }
}

/* Word 式批注：右侧批注栏 + 连线，不弹窗 */
function addNote(payload) {
  const blockIndex = payload.blockIndex ?? sel.value?.blockIndex
  if (blockIndex == null) return flash('先在材料里选中文字')
  annos.value = [
    ...annos.value,
    {
      id: payload.id || Date.now() + Math.random(),
      blockIndex,
      from: payload.from ?? sel.value.from,
      to: payload.to ?? sel.value.to,
      quote: payload.quote || (sel.value?.text || '').slice(0, 60),
      kind: 'note',
      note: payload.note || '',
    },
  ]
  touch()
}

function updateNote({ id, note }) {
  annos.value = annos.value.map((a) => (a.id === id ? { ...a, note } : a))
  touch()
}

function removeNote(id) {
  annos.value = annos.value.filter((a) => a.id !== id)
  touch()
}

function clearMarks() {
  const s = sel.value
  if (!s) return
  const before = annos.value.length
  annos.value = annos.value.filter((a) => !(a.blockIndex === s.blockIndex && a.from < s.to && a.to > s.from))
  touch()
  flash(before === annos.value.length ? '这里没有标注' : '已清除标注')
}

function removeAnno(id) {
  annos.value = annos.value.filter((a) => a.id !== id)
  touch()
}

/* ---------------- 新建 ---------------- */

function commitGrid() {
  const g = askGrid.value
  if (!g) return
  const chars = Math.max(25, Number(g.chars) || 200)
  const title = g.title.trim() || `第${questions.value.length + 1}题`
  blocks.value = [
    ...blocks.value,
    { type: 'prompt', title, attrs: { cols: 25, chars, indent: 2 }, lines: (g.prompt || '').split('\n') },
    { type: 'grid', title, attrs: { cols: 25, chars, indent: 2 }, lines: [], section: '' },
  ]
  askGrid.value = null
  activeQ.value = questions.value.length - 1
  touch()
  flash(`已新建「${title}」${chars} 字`)
}

function removeQuestion() {
  const q = current.value
  if (!q) return
  const drop = new Set([q.grid.index])
  if (q.prompt) drop.add(q.prompt.index)
  for (const m of q.materials) drop.add(m.index)
  blocks.value = blocks.value.filter((_, idx) => !drop.has(idx))
  annos.value = annos.value
    .filter((a) => !drop.has(a.blockIndex))
    .map((a) => {
      let shift = 0
      for (const d of drop) if (d < a.blockIndex) shift += 1
      return { ...a, blockIndex: a.blockIndex - shift }
    })
  activeQ.value = Math.max(0, activeQ.value - 1)
  touch()
}

/* ---------------- 导入 PDF ---------------- */

async function importPdf() {
  const api = window.api
  if (!api?.pickPdf) return flash('浏览器模式不支持导入，请用桌面版')
  const picked = await api.pickPdf()
  if (!picked) return
  await flushCurrentBook()
  const st = await api.getSettings()
  if (!st.hasKey) flash('未填 API Key，先用规则解析（可在「设置」里补）')
  await runImport(picked)
}

async function runImport(picked) {
  const api = window.api
  importing.value = { kind: 'book', name: picked.name, stage: 'extract', done: 0, total: 0 }
  progressPct.value = 2
  const off = api.onImportProgress((p) => {
    if (!importing.value) return
    importing.value = { ...importing.value, ...p }
    if (p.stage === 'ocr') progressPct.value = p.total ? 25 : 8
    if (p.stage === 'extract' && p.total) progressPct.value = Math.round((p.done / p.total) * 25)
    if (p.stage === 'ai' && p.total) progressPct.value = 25 + Math.round((p.done / p.total) * 74)
  })

  try {
    const res = await api.runImport({ filePath: picked.filePath, withAi: true })
    applyImport(res)
    flash(`导入完成：${res.questions.length} 道题（${res.mode === 'ai' ? 'AI 解析' : '规则解析'}）`)
  } catch (err) {
    const msg = String(err?.message || err)
    if (msg.includes('NO_API_KEY')) {
      pendingPdf.value = picked
      settingsOpen.value = true
    } else {
      flash('导入失败：' + msg.slice(0, 80))
    }
  } finally {
    off?.()
    importing.value = null
    progressPct.value = 0
  }
}

function applyImport(res) {
  blocks.value = questionsToBlocks(res)
  annos.value = []
  currentBookId.value = '' // 新导入 = 新题本，别覆盖题本库里已经打开的那本
  answersDoc.value = null
  gradesDoc.value = { items: {} }
  viewMode.value = 'write'
  activeLoss.value = -1
  reportIdx.value = 0
  activeQ.value = 0
  filePath.value = ''
  fileName.value = res.name?.replace(/\.pdf$/i, '') || '导入题本'
  touch()
  dirty.value = false
  saveToLibrary()
}

/* 导入过的题本存进本机题本库，下次打开还在 */
async function saveToLibrary() {
  const api = window.api
  if (!api?.saveBook || !fileName.value) return
  const id = currentBookId.value || fileName.value.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 40) + '-' + Date.now().toString(36)
  currentBookId.value = id
  const r = await api.saveBook({
      id,
      name: fileName.value,
      questionCount: questions.value.length,
      outline: outlineOfBlocks(blocks.value),
      doc: serializeDoc(blocks.value),
      anno: JSON.stringify(annos.value),
    })
  if (r?.id) {
    currentBookId.value = r.id
    loadLibrary()
  }
}

/* ---------------- 记忆：上次打开的题本 / 每本题看到第几题 ---------------- */

function readLastQMap() {
  try {
    const m = JSON.parse(localStorage.getItem('shenlun.lastQ') || '{}')
    return m && typeof m === 'object' ? m : {}
  } catch {
    return {}
  }
}

function rememberQ(bookId, idx) {
  if (!bookId || !Number.isInteger(idx)) return
  const m = readLastQMap()
  if (m[bookId] === idx) return
  m[bookId] = idx
  localStorage.setItem('shenlun.lastQ', JSON.stringify(m))
}

watch(activeQ, (v) => rememberQ(currentBookId.value, v))
watch(activeQ, () => {
  if (viewMode.value !== 'write') viewMode.value = 'write'
  activeLoss.value = -1
  reportIdx.value = 0
})
watch(currentBookId, (id) => {
  if (id) localStorage.setItem('shenlun.lastBook', id)
})

/** 切题本 / 打开文件前，把当前题本的改动写回题本库，别丢作答 */
async function flushCurrentBook() {
  const api = window.api
  if (!currentBookId.value || !dirty.value || !api?.saveBook) return
  try {
    await api.saveBook({
      id: currentBookId.value,
      name: fileName.value,
      questionCount: questions.value.length,
      outline: outlineOfBlocks(blocks.value),
      doc: serializeDoc(blocks.value),
      anno: JSON.stringify(annos.value),
    })
    dirty.value = false
  } catch {
    /* 存失败就保持 dirty，不阻塞切换 */
  }
}

/* 打开题本库里的某本题本 */
async function openBook(id) {
  const api = window.api
  if (!api?.loadBook) return
  if (id !== currentBookId.value) await flushCurrentBook()
  const b = await api.loadBook(id)
  if (!b) return flash('这道题本打不开了')
  filePath.value = ''
  currentBookId.value = b.id
  fileName.value = b.name || '导入题本'
  blocks.value = parseDoc(b.doc || '')
  annos.value = []
  if (b.anno) {
    try {
      annos.value = JSON.parse(b.anno)
    } catch {
      annos.value = []
    }
  }
  answersDoc.value = api.loadAnswers ? await api.loadAnswers(b.id) : null
  gradesDoc.value = (api.loadGrades ? await api.loadGrades(b.id) : null) || { items: {} }
  viewMode.value = 'write'
  activeLoss.value = -1
  reportIdx.value = 0
  const lastQ = readLastQMap()
  const want = Number.isInteger(lastQ[b.id]) ? lastQ[b.id] : 0
  const qTotal = questions.value.length
  activeQ.value = Math.max(0, Math.min(want, Math.max(0, qTotal - 1)))
  sel.value = null
  dirty.value = false
  if (!(b.outline || []).length) {
    outlineCache.value = { ...outlineCache.value, [b.id]: outlineOfBlocks(blocks.value) }
  }
  flash('已打开：' + fileName.value)
}

const library = ref([])
const libraryOpen = ref(false)

/* ---------------- 目录：悬停展开 + 题本文件夹树 ---------------- */

let navTimer = 0
function onNavEnter() {
  clearTimeout(navTimer)
  if (navOpen.value || navHover.value) return
  navTimer = setTimeout(() => {
    if (!navOpen.value) navHover.value = true
  }, 90)
}
function onNavLeave() {
  clearTimeout(navTimer)
  if (!navHover.value) return
  navTimer = setTimeout(() => {
    navHover.value = false
  }, 260)
}
function togglePin() {
  navOpen.value = !navOpen.value
  if (navOpen.value) navHover.value = false
  clearTimeout(navTimer)
}

/** 从 blocks 里抽出一份轻量目录（题本文件夹展开用） */
function outlineOfBlocks(list) {
  const out = []
  let sec = ''
  let n = 0
  for (const b of list) {
    if (b.type === 'section') sec = b.title || ''
    else if (b.type === 'grid') {
      out.push({ section: sec, title: b.title || `第${n + 1}题`, i: n })
      n++
    }
  }
  return out
}

function outlineOf(b) {
  return (b.outline && b.outline.length ? b.outline : outlineCache.value[b.id]) || []
}

/** 目录按章节分组（只合并相邻同章节的） */
function outlineGroups(b) {
  const out = []
  for (const it of outlineOf(b)) {
    const sec = it.section || ''
    if (!out.length || out[out.length - 1].section !== sec) out.push({ section: sec, items: [] })
    out[out.length - 1].items.push(it)
  }
  return out
}

/** 默认只展开当前题本；手动开合过的以手动状态为准 */
function isOpen(id) {
  return id in openBooks.value ? Boolean(openBooks.value[id]) : id === currentBookId.value
}

async function toggleBook(b) {
  const open = !isOpen(b.id)
  openBooks.value = { ...openBooks.value, [b.id]: open }
  const has = (b.outline && b.outline.length) || outlineCache.value[b.id]
  if (!open || has || !window.api?.loadBook) return
  const full = await window.api.loadBook(b.id)
  if (full?.doc) {
    outlineCache.value = { ...outlineCache.value, [b.id]: outlineOfBlocks(parseDoc(full.doc)) }
  }
}

async function openQuestion(b, it) {
  if (b.id !== currentBookId.value) await openBook(b.id)
  if (Number.isInteger(it.i) && it.i >= 0 && it.i < questions.value.length) activeQ.value = it.i
}

async function removeBook(id) {
  const api = window.api
  if (!api?.removeBook) return
  await api.removeBook(id)
  if (currentBookId.value === id) currentBookId.value = ''
  if (localStorage.getItem('shenlun.lastBook') === id) localStorage.removeItem('shenlun.lastBook')
  const m = readLastQMap()
  if (id in m) {
    delete m[id]
    localStorage.setItem('shenlun.lastQ', JSON.stringify(m))
  }
  await loadLibrary()
}

/* ---------------- AI 批改（只按标准答案批改） ---------------- */

function parseFullScore(text) {
  const m = String(text || '').match(/[（(]\s*(\d{1,3})\s*分\s*[)）]/)
  const n = m ? Number(m[1]) : 0
  return n > 0 && n <= 100 ? n : 0
}

async function grade() {
  const api = window.api
  const q = current.value
  if (!q) return
  const ans = currentAnswer.value
  if (!ans?.standardAnswer) return flash('这道题还没有标准答案：先导入答案本 PDF')
  const answer = (q.grid.block.lines || []).join('\n').trim()
  if (!answer) return flash('格纸上还没写答案')
  if (!currentBookId.value) return flash('先保存题本，再批改')
  if (!api?.gradeRun) return flash('浏览器模式不支持批改，请用桌面版')
  const st = await api.getSettings()
  if (!st?.hasKey) {
    settingsOpen.value = true
    flash('先填 DeepSeek API Key 才能批改')
    return
  }
  const promptText = (q.prompt?.block.lines || []).join('\n')
  const fullScore = Number(ans.fullScore) || parseFullScore(promptText) || 0
  const materials = currentMaterials.value.map((m) => ({
    label: m.block.title || '材料',
    paragraphs: (m.block.lines || []).map((l) => String(l).trim()).filter(Boolean),
  }))
  await flushCurrentBook()
  grading.value = true
  try {
    const res = await api.gradeRun({
      title: q.grid.title,
      prompt: promptText,
      fullScore,
      standardAnswer: ans.standardAnswer,
      analysis: ans.analysis || '',
      materials,
      answer,
      rubric: ans.rubric ? JSON.parse(JSON.stringify(ans.rubric)) : null,
      bookId: currentBookId.value,
      qIndex: activeQ.value,
    })
    // 首次批改时主进程会生成并缓存评分细则，这里重新读一下答案库以便结果页显示「评分细则」
    if (!ans.rubric && api.loadAnswers) {
      const fresh = await api.loadAnswers(currentBookId.value)
      if (fresh?.items?.[String(activeQ.value)]?.rubric) answersDoc.value = fresh
    }
    const attempt = {
      id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      content: answer,
      chars: cellCount(answer.replace(/[　\s]/g, '')),
      fullScore: res.fullScore || fullScore,
      score: res.total,
      result: res,
      model: 'deepseek-flash',
    }
    const list = api.addGrade ? await api.addGrade({ bookId: currentBookId.value, qIndex: activeQ.value, attempt }) : [attempt]
    gradesDoc.value = {
      ...gradesDoc.value,
      items: { ...(gradesDoc.value?.items || {}), [String(activeQ.value)]: list },
    }
    reportIdx.value = 0
    activeLoss.value = -1
    viewMode.value = 'grade'
  } catch (err) {
    const msg = String(err?.message || err)
    if (msg.includes('NO_API_KEY')) {
      settingsOpen.value = true
      flash('先填 DeepSeek API Key 才能批改')
    } else {
      flash('批改失败：' + msg.slice(0, 90))
    }
  } finally {
    grading.value = false
  }
}

function backToWrite() {
  viewMode.value = 'write'
  activeLoss.value = -1
}

function openHistory() {
  if (!currentGrades.value.length) return flash('这道题还没有批改记录')
  reportIdx.value = 0
  activeLoss.value = -1
  viewMode.value = 'grade'
}

function selectAttempt(k) {
  if (k < 0 || k >= currentGrades.value.length) return
  reportIdx.value = k
  activeLoss.value = -1
}

/* ---------------- 导入答案本 PDF ---------------- */

async function importAnswers() {
  const api = window.api
  if (!api?.pickAnswerPdf) return flash('浏览器模式不支持导入，请用桌面版')
  if (!currentBookId.value || !current.value) return flash('先打开一本题本，再导入它的答案本')
  const picked = await api.pickAnswerPdf()
  if (!picked) return
  await flushCurrentBook()
  const st = await api.getSettings()
  if (!st.hasKey) flash('未填 API Key：只按规则整理答案排版（可在「设置」里补）')
  const bid = currentBookId.value
  importing.value = { kind: 'answer', name: picked.name, stage: 'extract', done: 0, total: 0 }
  progressPct.value = 2
  const off = api.onImportProgress((p) => {
    if (!importing.value) return
    importing.value = { ...importing.value, ...p }
    if (p.stage === 'ocr') progressPct.value = p.total ? 25 : 8
    if (p.stage === 'extract' && p.total) progressPct.value = Math.round((p.done / p.total) * 25)
    if (p.stage === 'ai' && p.total) progressPct.value = 25 + Math.round((p.done / p.total) * 74)
  })
  try {
    const res = await api.importAnswers({
      filePath: picked.filePath,
      bookId: bid,
      outline: outlineOfBlocks(blocks.value),
      withAi: true,
    })
    answersDoc.value = (await api.loadAnswers(bid)) || null
    viewMode.value = 'write'
    const miss = res.unmatched && res.unmatched.length ? `；没匹配上：${res.unmatched.join('、')}` : ''
    flash(`答案本已导入：${res.matched}/${res.total} 节配好标准答案${miss}`)
  } catch (err) {
    const msg = String(err?.message || err)
    flash('导入答案本失败：' + msg.slice(0, 90))
  } finally {
    off?.()
    importing.value = null
    progressPct.value = 0
  }
}

/* ---------------- 单题标准答案（手动粘贴） ---------------- */

function openAnswerEditor() {
  if (!current.value) return
  if (!currentBookId.value) return flash('先保存题本，再粘贴答案')
  const ans = currentAnswer.value
  const promptText = (current.value.prompt?.block.lines || []).join('\n')
  answerEditor.value = {
    fullScore: Number(ans?.fullScore) || parseFullScore(promptText) || 0,
    standardAnswer: ans?.standardAnswer || '',
    analysis: ans?.analysis || '',
  }
}

async function saveManualAnswer() {
  const api = window.api
  const ed = answerEditor.value
  if (!ed) return
  if (!api?.setAnswer) return flash('浏览器模式不支持，请用桌面版')
  if (!currentBookId.value) return flash('先保存题本，再粘贴答案')
  const text = String(ed.standardAnswer || '').trim()
  if (!text) return flash('请先粘贴标准答案')
  const fullScore = Number(ed.fullScore) || 0
  if (!(fullScore > 0 && fullScore <= 100)) return flash('请填写满分（1~100）')
  savingAnswer.value = true
  try {
    const item = {
      qTitle: current.value.grid.title || '',
      title: current.value.grid.title || '',
      fullScore,
      type: '手动录入',
      standardAnswer: text,
      analysis: String(ed.analysis || '').trim(),
    }
    const doc = await api.setAnswer({ bookId: currentBookId.value, qIndex: activeQ.value, item })
    answersDoc.value = doc || {
      ...(answersDoc.value || {}),
      items: { ...(answersDoc.value?.items || {}), [String(activeQ.value)]: { ...item, manual: true } },
    }
    answerEditor.value = null
    flash('已保存本题标准答案，可以批改了')
  } catch (err) {
    flash('保存失败：' + String(err?.message || err).slice(0, 90))
  } finally {
    savingAnswer.value = false
  }
}

/* ---------------- 设置 ---------------- */

async function saveSettings() {
  const api = window.api
  if (!api?.setSettings) return flash('浏览器模式不支持设置')
  const patch = { model: modelInput.value }
  if (keyInput.value.trim()) patch.apiKey = keyInput.value.trim()
  await api.setSettings(patch)
  const st = await api.getSettings()
  keyHint.value = st.hasKey ? `已保存 ${st.masked}` : 'sk-…'
  keyInput.value = ''
  settingsOpen.value = false
  flash('已保存')
  if (pendingPdf.value) {
    const p = pendingPdf.value
    pendingPdf.value = null
    if (st.hasKey) await runImport(p)
  }
}

/* ---------------- 文件 ---------------- */

async function openFile() {
  const api = window.api
  if (!api) return flash('浏览器模式不支持打开文件')
  await flushCurrentBook()
  const r = await api.openFile()
  if (!r) return
  filePath.value = r.filePath
  fileName.value = r.filePath.split(/[\\/]/).pop()
  currentBookId.value = ''
  answersDoc.value = null
  gradesDoc.value = { items: {} }
  viewMode.value = 'write'
  activeLoss.value = -1
  reportIdx.value = 0
  blocks.value = parseDoc(r.content)
  annos.value = []
  const raw = await api.loadAnno(r.filePath)
  if (raw) {
    try {
      annos.value = JSON.parse(raw)
    } catch {
      annos.value = []
    }
  }
  activeQ.value = 0
  sel.value = null
  dirty.value = false
  flash('已打开')
}

async function saveFile() {
  const api = window.api
  if (!api) return flash('浏览器模式不支持保存')
  const r = await api.saveFile(filePath.value, serializeDoc(blocks.value))
  if (!r) return
  filePath.value = r.filePath
  fileName.value = r.filePath.split(/[\\/]/).pop()
  await api.saveAnno(r.filePath, JSON.stringify(annos.value, null, 2))
  dirty.value = false
  flash('已保存')
  if (currentBookId.value) saveToLibrary()
}

/* 打开「我的题本」里的一本：载入上次保存的正文 + 批注 */
</script>
