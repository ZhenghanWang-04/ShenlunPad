/**
 * DeepSeek OCR API（POST /v1/tools/ocr）
 * 文档：https://api-docs.deepseek.com/zh-cn/guides/ocr/
 *
 * 输入 PDF（≤100 MiB、≤1000 页），按页返回识别文字（markdown 风格，段落之间空行）。
 * 计费：1.5 元 / 1000 页；单次请求从上传起 180 秒内必须完成。
 */

const OCR_ENDPOINT = 'https://api.deepseek.com/v1/tools/ocr'

/** 把 OCR 返回的 markdown/HTML 片段整理成纯文本：去掉转义、把 HTML 表格摊平 */
export function cleanOcrText(raw) {
  let t = String(raw || '')
  // OCR 逐页识别时可能带布局标记 <｜ref｜>…<｜/ref｜> 及坐标 [[x1,y1,x2,y2]]，直接删掉
  t = t.replace(/<｜[^>]*?｜>/g, '')
  t = t.replace(/\[\[\s*\d+(?:\s*,\s*\d+){3}\s*\]\]/g, '')
  // LaTeX 风格转义：\( \) \% \_ …
  t = t.replace(/\\([\\()\[\]{}%_*#+.!~|>$])/g, '$1')
  // HTML 表格（参考答案常用表格排版）→ 每行一段，单元格用空格分隔
  if (/<table[\s>]/i.test(t)) {
    t = t.replace(/<table[\s\S]*?<\/table>/gi, (block) => {
      const rows = block.match(/<tr[\s\S]*?<\/tr>/gi) || []
      return (
        '\n' +
        rows
          .map((tr) =>
            tr
              .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' ')
              .replace(/<[^>]+>/g, '')
              .replace(/&nbsp;/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .trim(),
          )
          .filter(Boolean)
          .join('\n') +
        '\n'
      )
    })
  }
  // 其它零散 HTML 标签（<br>、<p> 等）
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(p|div|caption|b|i|u|span|sup|sub)[^>]*>/gi, '')
  // 统一换行，保留段落空行
  return t
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * 调 OCR 接口识别整个 PDF，返回与本地 pdfjs 提取相同形状的页数组
 * @returns {{pages: {index:number,text:string}[], pageCount:number, usage:any}}
 */
export async function ocrPdf(fetchImpl, apiKey, filePath, fs, opts = {}) {
  const buf = typeof fs.readFileSync === 'function' ? fs.readFileSync(filePath) : await fs.readFile(filePath)
  const name = String(filePath).split(/[\\/]/).pop() || 'file.pdf'
  const form = new FormData()
  form.append('purpose', opts.purpose || 'text_recognition')
  form.append('file', new Blob([buf], { type: 'application/pdf' }), name)

  const timeoutMs = opts.timeoutMs || 200000
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  let res
  try {
    res = await fetchImpl(OCR_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: ctl.signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('OCR 超时（180 秒内未完成）')
    throw err
  } finally {
    clearTimeout(timer)
  }

  const text = await res.text()
  let json
  try {
    // 识别期间服务端会发送换行符保活，JSON 前可能有前导空白
    json = JSON.parse(text.replace(/^\s+/, ''))
  } catch {
    throw new Error(`OCR 返回无法解析（HTTP ${res.status}）`)
  }
  if (!res.ok || json.error) {
    const m = json?.error?.message || `HTTP ${res.status}`
    throw new Error(String(m).slice(0, 200))
  }
  const list = Array.isArray(json.pages) ? json.pages : []
  const pages = list.map((p) => ({ index: Number(p.index) + 1, text: cleanOcrText(p.text || '') }))
  // 单页输出达到上限时 finish_reason='length'，该页文字不完整，调用方可用本地文字层补
  const truncated = list.filter((p) => p.finish_reason && p.finish_reason !== 'stop').map((p) => Number(p.index) + 1)
  return { pages, pageCount: Number(json.page_count) || pages.length, usage: json.usage || null, truncated }
}

export default { ocrPdf, cleanOcrText }
