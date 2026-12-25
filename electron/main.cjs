const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const isDev = !app.isPackaged
let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#faf7f0',
    title: '申论格纸写作台',
    frame: false,
    thickFrame: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // 支持「用这个程序打开 PDF」：把 pdf 路径作为启动参数传进来
  const pdfArg = process.argv.slice(1).find((a) => /\.pdf$/i.test(a))
  if (pdfArg) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(() => win.webContents.send('import:auto', { filePath: pdfArg }), 800)
    })
  }
}

/* ---------------- 题本库（导入过的题本持久化，下次打开还在） ---------------- */

function booksDir() {
  return path.join(app.getPath('userData'), 'books')
}
function bookFile(id) {
  return path.join(booksDir(), String(id).replace(/[^\w.\-一-龥]/g, '_') + '.json')
}
function safeId(name) {
  return String(name || 'book').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 60)
}

ipcMain.handle('books:list', async () => {
  try {
    const names = await fs.readdir(booksDir())
    const out = []
    for (const f of names.filter((x) => x.endsWith('.json'))) {
      try {
        const j = JSON.parse(await fs.readFile(path.join(booksDir(), f), 'utf8'))
        out.push({ id: j.id, name: j.name, questions: j.questionCount || 0, updatedAt: j.updatedAt || 0, outline: Array.isArray(j.outline) ? j.outline : null })
      } catch {}
    }
    out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    return out
  } catch {
    return []
  }
})

ipcMain.handle('books:save', async (_e, book) => {
  await fs.mkdir(booksDir(), { recursive: true })
  const id = book.id || safeId(book.name) + '-' + Date.now().toString(36)
  const data = { ...book, id, updatedAt: Date.now() }
  await fs.writeFile(bookFile(id), JSON.stringify(data), 'utf8')
  return { id }
})

ipcMain.handle('books:load', async (_e, id) => {
  try {
    return JSON.parse(await fs.readFile(bookFile(id), 'utf8'))
  } catch {
    return null
  }
})

ipcMain.handle('books:remove', async (_e, id) => {
  try {
    await fs.unlink(bookFile(id))
  } catch {
    /* ignore */
  }
  // 题本删掉时，它的标准答案库与批改记录一起清掉
  for (const dir of [answersDir(), gradesDir()]) {
    try {
      await fs.unlink(dataFile(dir, id))
    } catch {
      /* ignore */
    }
  }
  return true
})

/** 读 PDF 文字：优先 DeepSeek OCR（段落清晰、无文字层也行），失败再回落本地 pdfjs 文字层 */
async function readPdfPages(send, apiKey, filePath, pdfjs, extractPages) {
  if (apiKey) {
    const { ocrPdf } = await import('./ocr.mjs')
    send({ stage: 'ocr', done: 0, total: 0 })
    try {
      const r = await ocrPdf(fetch, apiKey, filePath, fs)
      let pages = r.pages
      if (r.truncated && r.truncated.length) {
        // OCR 个别页输出超长被截断（finish_reason=length）：尝试用本地文字层补这几页
        try {
          const local = await extractPages(pdfjs, filePath, fs)
          const byIdx = new Map(local.map((p) => [p.index, p]))
          pages = pages.map((p) => {
            if (!r.truncated.includes(p.index)) return p
            const lp = byIdx.get(p.index)
            return lp && lp.text && lp.text.trim().length > 30 ? { ...p, text: lp.text } : p
          })
        } catch {
          /* 本地也没有文字层（扫描版）：保留 OCR 结果 */
        }
      }
      send({ stage: 'ocr', done: r.pageCount, total: r.pageCount })
      return pages
    } catch (err) {
      send({ stage: 'ocr', done: 0, total: 0, error: String(err?.message || err).slice(0, 100) })
    }
  }
  send({ stage: 'extract', done: 0, total: 0 })
  return await extractPages(pdfjs, filePath, fs, send)
}

/* ---------------- 标准答案库 / 批改记录 ---------------- */

function answersDir() {
  return path.join(app.getPath('userData'), 'answers')
}
function gradesDir() {
  return path.join(app.getPath('userData'), 'grades')
}
function dataFile(dir, id) {
  return path.join(dir, safeId(id) + '.json')
}

ipcMain.handle('answers:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择题本对应的答案本 PDF',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  return { filePath: r.filePaths[0], name: path.basename(r.filePaths[0]) }
})

ipcMain.handle('answers:import', async (e, { filePath, bookId, outline, withAi = true }) => {
  const send = (p) => e.sender.send('import:progress', p)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { extractPages } = await import('./importer.mjs')
  const { parseAnswerSections, structureAnswer, matchAnswers } = await import('./answers.mjs')
  const settings = await readSettings()
  const apiKey = settings.apiKey

  const pages = await readPdfPages(send, apiKey, filePath, pdfjs, extractPages)
  const secs = parseAnswerSections(pages)
  if (!secs.length) throw new Error('没找到答案：这份 PDF 里没有「解析 / 参考答案」段落（或是扫描图片）')

  const useAi = Boolean(withAi && apiKey)
  const out = new Array(secs.length).fill(null)
  let done = 0

  if (!useAi) {
    secs.forEach((s, i) => (out[i] = { ...s, standardAnswer: s.cleanAnswer }))
    send({ stage: 'done', done: secs.length, total: secs.length })
  } else {
    const CONCURRENCY = Number(process.env.SHENLUN_CONCURRENCY) || 5
    let cursor = 0
    async function worker() {
      while (true) {
        const i = cursor++
        if (i >= secs.length) return
        const s = secs[i]
        send({ stage: 'ai', done, total: secs.length, title: s.title })
        try {
          const st = await structureAnswer(fetch, apiKey, s, { model: settings.model })
          out[i] = { ...s, standardAnswer: st.standardAnswer, fullScore: st.fullScore || s.fullScore, type: st.type || s.type, ai: st.ai }
        } catch {
          out[i] = { ...s, standardAnswer: s.cleanAnswer, ai: false }
        }
        done++
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, secs.length) }, worker))
    send({ stage: 'done', done: secs.length, total: secs.length })
  }

  const sections = out.filter(Boolean)
  const { items, unmatched } = matchAnswers(sections, outline || [])
  await fs.mkdir(answersDir(), { recursive: true })
  await fs.writeFile(
    dataFile(answersDir(), bookId),
    JSON.stringify({ bookId, source: path.basename(filePath), importedAt: Date.now(), count: Object.keys(items).length, items }),
    'utf8'
  )
  return {
    name: path.basename(filePath),
    mode: useAi ? 'ai' : 'rule',
    total: sections.length,
    matched: Object.keys(items).length,
    unmatched,
  }
})

ipcMain.handle('answers:set', async (_e, { bookId, qIndex, item }) => {
  if (!bookId || qIndex == null) throw new Error('缺少题本或题号')
  const text = String(item?.standardAnswer || '').trim()
  if (!text) throw new Error('标准答案不能为空')
  await fs.mkdir(answersDir(), { recursive: true })
  const file = dataFile(answersDir(), bookId)
  let doc = { bookId, source: '手动粘贴', importedAt: Date.now(), count: 0, items: {} }
  try {
    doc = JSON.parse(await fs.readFile(file, 'utf8'))
    doc.items = doc.items || {}
  } catch {
    /* 新文件 */
  }
  const key = String(qIndex)
  const prev = doc.items[key] || {}
  const next = {
    ...prev,
    qTitle: item.qTitle || prev.qTitle || '',
    title: item.title || prev.title || item.qTitle || '',
    fullScore: Number(item.fullScore) || Number(prev.fullScore) || 0,
    type: item.type || prev.type || '手动录入',
    standardAnswer: text,
    analysis: String(item.analysis ?? prev.analysis ?? '').trim(),
    manual: true,
    updatedAt: Date.now(),
  }
  // 标准答案改了就作废旧评分细则（下次批改按新答案重新生成）
  if (prev.standardAnswer && prev.standardAnswer !== text) next.rubric = null
  else if (prev.rubric) next.rubric = prev.rubric
  doc.items[key] = next
  doc.count = Object.keys(doc.items).length
  doc.updatedAt = Date.now()
  await fs.writeFile(file, JSON.stringify(doc), 'utf8')
  return doc
})

ipcMain.handle('answers:load', async (_e, bookId) => {
  try {
    return JSON.parse(await fs.readFile(dataFile(answersDir(), bookId), 'utf8'))
  } catch {
    return null
  }
})

ipcMain.handle('grades:load', async (_e, bookId) => {
  try {
    const j = JSON.parse(await fs.readFile(dataFile(gradesDir(), bookId), 'utf8'))
    return { items: j.items || {} }
  } catch {
    return { items: {} }
  }
})

ipcMain.handle('grades:add', async (_e, { bookId, qIndex, attempt }) => {
  await fs.mkdir(gradesDir(), { recursive: true })
  let doc = { bookId, items: {} }
  try {
    doc = JSON.parse(await fs.readFile(dataFile(gradesDir(), bookId), 'utf8'))
    doc.items = doc.items || {}
  } catch {
    /* 新文件 */
  }
  const key = String(qIndex)
  const list = [attempt, ...(doc.items[key] || [])].slice(0, 3)
  doc.items[key] = list
  await fs.writeFile(dataFile(gradesDir(), bookId), JSON.stringify(doc), 'utf8')
  return list
})

/** 首次批改某题时若答案库里还没有评分细则，就用标准答案生成一次并写回 answers/<bookId>.json 缓存 */
async function ensureRubric(payload, settings) {
  const { bookId, qIndex } = payload || {}
  if (!bookId || qIndex == null) return payload
  if (payload.rubric && (payload.rubric.kind === 'essay' || payload.rubric.points?.length)) return payload
  const file = dataFile(answersDir(), bookId)
  let doc
  try {
    doc = JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {
    return payload
  }
  const key = String(qIndex)
  const item = doc.items?.[key]
  if (!item?.standardAnswer) return payload
  if (!item.rubric || (!item.rubric.points?.length && item.rubric.kind !== 'essay')) {
    try {
      const { makeRubric } = await import('./rubric.mjs')
      const fullScore = Number(payload.fullScore) || Number(item.fullScore) || 0
      item.rubric = await makeRubric(fetch, settings.apiKey, {
        title: payload.title || item.qTitle || item.title || '',
        prompt: payload.prompt || '',
        fullScore,
        type: item.type || '',
        standardAnswer: payload.standardAnswer || item.standardAnswer,
        analysis: payload.analysis || item.analysis || '',
      })
      doc.items[key] = item
      await fs.writeFile(file, JSON.stringify(doc), 'utf8')
    } catch (err) {
      console.warn('[rubric] 生成失败，本次按自由评阅：', err?.message || err)
      return payload
    }
  }
  return { ...payload, rubric: item.rubric }
}

ipcMain.handle('grade:run', async (_e, payload) => {
  const settings = await readSettings()
  if (!settings.apiKey) throw new Error('NO_API_KEY')
  const p = await ensureRubric(payload, settings)
  const { gradeAnswer } = await import('./grade.mjs')
  return await gradeAnswer(fetch, settings.apiKey, p)
})

/* ---------------- 文件 IPC ---------------- */

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '打开文稿',
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'txt'] },
      { name: '全部文件', extensions: ['*'] },
    ],
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  const filePath = r.filePaths[0]
  const content = await fs.readFile(filePath, 'utf8')
  return { filePath, content }
})

ipcMain.handle('file:save', async (_e, { filePath, content }) => {
  if (!filePath) {
    const r = await dialog.showSaveDialog(win, {
      title: '保存文稿',
      defaultPath: '申论练习.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (r.canceled || !r.filePath) return null
    filePath = r.filePath
  }
  await fs.writeFile(filePath, content, 'utf8')
  return { filePath }
})

/** 伴随批注文件 xxx.md.anno.json */
ipcMain.handle('anno:load', async (_e, filePath) => {
  if (!filePath) return null
  try {
    return await fs.readFile(filePath + '.anno.json', 'utf8')
  } catch {
    return null
  }
})

ipcMain.handle('anno:save', async (_e, { filePath, data }) => {
  if (!filePath) return null
  await fs.writeFile(filePath + '.anno.json', data, 'utf8')
  return true
})

ipcMain.handle('window:title', (_e, title) => {
  if (win) win.setTitle(title || '申论格纸写作台')
  return true
})

ipcMain.handle('win:minimize', () => win?.minimize())
ipcMain.handle('win:toggle-max', () => {
  if (!win) return false
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
  return win.isMaximized()
})
ipcMain.handle('win:close', () => win?.close())
ipcMain.handle('win:is-max', () => Boolean(win?.isMaximized()))

/* ---------------- 剪贴板 ---------------- */

ipcMain.handle('clip:write', (_e, text) => {
  clipboard.writeText(String(text ?? ''))
  return true
})

/* ---------------- 设置（API Key 等） ---------------- */

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json')
}

async function readSettings() {
  try {
    return JSON.parse(await fs.readFile(settingsFile(), 'utf8'))
  } catch {
    return {}
  }
}

ipcMain.handle('settings:get', async () => {
  const s = await readSettings()
  // 只回传「有没有配 key」，不把明文 key 发到渲染进程
  return { hasKey: Boolean(s.apiKey), model: s.model || 'deepseek-chat', masked: s.apiKey ? s.apiKey.slice(0, 6) + '****' : '' }
})

ipcMain.handle('settings:set', async (_e, patch) => {
  const cur = await readSettings()
  const next = { ...cur, ...patch }
  await fs.mkdir(path.dirname(settingsFile()), { recursive: true })
  await fs.writeFile(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  return { hasKey: Boolean(next.apiKey) }
})

/* ---------------- PDF 题本导入 ---------------- */

ipcMain.handle('import:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择题本 PDF',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  return { filePath: r.filePaths[0], name: path.basename(r.filePaths[0]) }
})

ipcMain.handle('import:run', async (e, { filePath, withAi = true }) => {
  const send = (p) => e.sender.send('import:progress', p)

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { extractPages, parseToc, locateEntries, sliceRanges, structureChunk, capacityOf, ruleSplit } = await import(
    './importer.mjs'
  )

  const settings = await readSettings()
  const apiKey = settings.apiKey
  const pages = await readPdfPages(send, apiKey, filePath, pdfjs, extractPages)

  const { tocPages, entries } = parseToc(pages)
  const located = locateEntries(pages, entries, tocPages)
  const ranges = sliceRanges(pages, located)

  if (!ranges.length) {
    throw new Error('没找到题目：这份 PDF 可能没有目录页或没有文字层')
  }

  const useAi = Boolean(withAi && apiKey)

  // 多路并发：题目之间互不依赖，按题目切片并行请求模型，最后按原顺序拼回去
  const questions = new Array(ranges.length).fill(null)
  let doneQ = 0
  if (!useAi) {
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]
      const g = ruleSplit(r.text)
      send({ stage: 'rule', done: doneQ, total: ranges.length, title: r.title })
      doneQ++
      questions[i] = [{
        title: r.title,
        section: r.section || '',
        question: g.question,
        requirements: g.requirements,
        materials: g.materials,
        charLimit: g.charLimit,
        capacity: capacityOf(g.charLimit),
        page: r.startPage,
        mode: 'rule',
      }]
    }
  } else {
    const CONCURRENCY = Number(process.env.SHENLUN_CONCURRENCY) || 5
    let cursor = 0
    async function worker() {
      while (true) {
        const i = cursor++
        if (i >= ranges.length) return
        const r = ranges[i]
        send({ stage: 'ai', done: doneQ, total: ranges.length, index: i + 1, title: r.title })
        try {
          const got = await structureChunk(fetch, apiKey, r.text, { model: settings.model })
          questions[i] = got.map((q) => ({
            // 标题以目录中的原标题为准（编号不会乱），模型给的是兜底
            title: r.title || q.title,
            section: r.section || '',
            question: q.question || '',
            requirements: q.requirements || [],
            materials: q.materials || [],
            charLimit: Number(q.charLimit) || 0,
            capacity: capacityOf(q.charLimit),
            page: r.startPage,
            mode: 'ai',
          }))
        } catch (err) {
          // 单题失败不影响整体，退回落规则切分
          const g = ruleSplit(r.text)
          questions[i] = [{
            title: r.title,
            section: r.section || '',
            question: g.question,
            requirements: g.requirements,
            materials: g.materials,
            charLimit: g.charLimit,
            capacity: capacityOf(g.charLimit),
            page: r.startPage,
            mode: 'rule',
            error: String(err.message || err),
          }]
        }
        doneQ++
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ranges.length) }, worker))
  }

  send({ stage: 'done', done: ranges.length, total: ranges.length })
  return {
    name: path.basename(filePath),
    mode: useAi ? 'ai' : 'rule',
    tocEntries: entries.length,
    pageOffset: located[0]?.offset ?? 0,
    questions: questions.flat(),
  }
})

/* ---------------- 生命周期 ---------------- */

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
