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

export async function chatJson(fetchImpl, apiKey, { model = 'deepseek-chat', system, user, temperature = 0.2, maxTokens, reasoningEffort, timeoutMs = 240000 }) {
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
  if (reasoningEffort) body.reasoning_effort = reasoningEffort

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
    throw new Error(`DeepSeek ${res.status}: ${detail.slice(0, 300)}`)
  }
  const json = await res.json()
  const choice = json.choices?.[0]
  const content = choice?.message?.content || '{}'
  try {
    return parseJsonLoose(content)
  } catch (err) {
    if (choice?.finish_reason === 'length') throw new Error('模型输出被截断（思考过长），请重试或减少上下文')
    throw err
  }
}
