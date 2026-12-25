/** DeepSeek（OpenAI 兼容）JSON 调用助手：导入题本 / 导入答案本 / 批改共用 */

export function parseJsonLoose(content) {
  const s = String(content || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
  try {
    return JSON.parse(s)
  } catch {
    /* 继续兜底 */
  }
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a >= 0 && b > a) {
    const cut = s.slice(a, b + 1)
    try {
      return JSON.parse(cut)
    } catch {
      try {
        return JSON.parse(cut.replace(/,\s*([}\]])/g, '$1'))
      } catch {
        /* ignore */
      }
    }
  }
  throw new Error('模型返回的不是合法 JSON')
}

/**
 * 调 DeepSeek 并要求 JSON 输出（response_format: json_object）
 * 按官方文档：模型输出无法识别为 JSON 时，API 会把非 JSON 内容替换成空格，
 * content 可能只有空白（finish_reason 仍可能是 stop）→ 这里自动重试，最后明确报错。
 */
export async function chatJson(
  fetchImpl,
  apiKey,
  { model = 'deepseek-chat', system, user, temperature = 0.2, maxTokens, reasoningEffort, thinking, timeoutMs = 240000, retries = 2 },
) {
  const body = {
    model,
    temperature,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  }
  if (maxTokens) body.max_tokens = maxTokens
  if (thinking) body.thinking = thinking // 如 { type: 'disabled' } 关闭思考模式（此时 temperature 才生效）
  // 思考模式关闭时不传 reasoning_effort
  if (reasoningEffort && thinking?.type !== 'disabled') body.reasoning_effort = reasoningEffort

  let lastErr = null
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    let res
    try {
      res = await fetchImpl('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: ctl.signal,
      })
    } catch (err) {
      if (err?.name === 'AbortError') throw new Error('请求超时，请稍后再试')
      throw err
    } finally {
      clearTimeout(timer)
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      const err = new Error(`DeepSeek ${res.status}: ${detail.slice(0, 300)}`)
      // 5xx / 429 是临时错误，可重试；其余直接报
      if ((res.status >= 500 || res.status === 429) && attempt < retries) {
        lastErr = err
        continue
      }
      throw err
    }
    const json = await res.json()
    const choice = json.choices?.[0]
    const content = String(choice?.message?.content || '').trim()

    if (!content) {
      lastErr = new Error('模型返回为空（JSON 输出未能生成），请重试')
      if (attempt < retries) continue
      throw lastErr
    }
    try {
      return parseJsonLoose(content)
    } catch (err) {
      if (choice?.finish_reason === 'length') throw new Error('模型输出被截断（思考过长），请重试或减少上下文')
      lastErr = err
      if (attempt < retries) continue
      throw err
    }
  }
  throw lastErr || new Error('请求失败')
}
