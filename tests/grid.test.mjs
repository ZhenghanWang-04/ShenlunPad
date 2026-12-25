import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, cellCount, breakParagraph, layout, normalizePunct, stats } from '../src/lib/grid.js'

const cellsOf = (line) => line.tokens.reduce((s, t) => s + t.width, 0)
const textsOf = (line) => line.tokens.map((t) => t.text)

test('一个汉字一格', () => {
  assert.equal(cellCount('你好'), 2)
})

test('全角标点各占一格', () => {
  assert.equal(cellCount('他说：“好。”'), 7) // 他 说 ： “ 好 。 ”
})

test('破折号与省略号各占两格', () => {
  assert.equal(cellCount('——'), 2)
  assert.equal(cellCount('……'), 2)
  assert.equal(cellCount('我想——不对……'), 8) // 我 想 ——(2) 不 对 ……(2)
})

test('破折号作为不可拆 token', () => {
  const tokens = tokenize('甲——乙')
  assert.equal(tokens.length, 3)
  assert.equal(tokens[1].text, '——')
  assert.equal(tokens[1].width, 2)
})

test('半角字母数字各占一格', () => {
  assert.equal(cellCount('2026'), 4)
  assert.equal(cellCount('PDCA'), 4)
})

test('每行 25 格，自动切行', () => {
  const text = '一'.repeat(60)
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 3)
  assert.equal(cellsOf(r.lines[0]), 25)
  assert.equal(cellsOf(r.lines[1]), 25)
  assert.equal(cellsOf(r.lines[2]), 10)
})

test('行首禁则：收尾标点挤进上一行最后一格（行末不留空）', () => {
  // 25 个字占满第一行，句号不能起行 → 挤进第 25 格（与「字」同格）
  const text = '字'.repeat(25) + '。'
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 1)
  assert.equal(cellsOf(r.lines[0]), 25)
  const last = r.lines[0].tokens[24]
  assert.equal(last.text, '字。')
  assert.equal(last.squeeze, true)
})

test('行首禁则：24 字 + 筑： → 第 25 格是「筑：」不留空', () => {
  const text = '字'.repeat(24) + '筑：运用'
  const r = layout(text, { cols: 25 })
  assert.equal(cellsOf(r.lines[0]), 25)
  assert.equal(r.lines[0].tokens[24].text, '筑：')
  assert.equal(r.lines[0].tokens[24].squeeze, true)
  assert.equal(r.lines[1].tokens[0].text, '运')
})

test('连续标点都挤在同一格', () => {
  const text = '字'.repeat(25) + '。）'
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 1)
  assert.equal(r.lines[0].tokens[24].text, '字。）')
})

test('行末禁则不再下沉：左引号留在行末，不留空格', () => {
  // 24 字 + 左引号恰好填满 25 格 → 左引号留在第 25 格，下一行从「甲」开始
  const text = '字'.repeat(24) + '“' + '甲'
  const r = layout(text, { cols: 25 })
  assert.equal(cellsOf(r.lines[0]), 25)
  assert.equal(r.lines[0].tokens[24].text, '“')
  assert.equal(r.lines[1].tokens[0].text, '甲')
})

test('破折号只剩 1 格时对半拆开跨行，不留空', () => {
  const text = '字'.repeat(24) + '——'
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 2)
  assert.equal(cellsOf(r.lines[0]), 25)
  assert.equal(r.lines[0].tokens[24].text, '—')
  assert.equal(r.lines[1].tokens[0].text, '—')
})

test('序号「1、」「1.」「10、」合并占一格，文字不变', () => {
  assert.equal(cellCount('1、'), 1)
  assert.equal(cellCount('1.'), 1)
  assert.equal(cellCount('10、'), 1)
  assert.equal(tokenize('1、甲')[0].text, '1、')
  assert.equal(tokenize('1、甲')[0].squeeze, true)
  // 不误伤：小数、3 位以上数字
  assert.equal(cellCount('3.5'), 3)
  assert.equal(cellCount('2023、'), 5)
  // 布局：1、 占 1 格后，第一行能放 24 个汉字
  const r = layout('1、' + '字'.repeat(24), { cols: 25 })
  assert.equal(r.lines.length, 1)
  assert.equal(cellsOf(r.lines[0]), 25)
})

test('分段：换行产生新行，空行保留', () => {
  const r = layout('甲乙\n\n丙丁', { cols: 25 })
  assert.equal(r.lines.length, 3)
  assert.equal(cellsOf(r.lines[0]), 2)
  assert.equal(cellsOf(r.lines[1]), 0)
  assert.equal(cellsOf(r.lines[2]), 2)
})

test('半角标点转全角', () => {
  assert.equal(normalizePunct('你好,世界.'), '你好，世界。')
  assert.equal(normalizePunct('真的吗?'), '真的吗？')
  assert.equal(normalizePunct('等等...'), '等等……')
})

test('字数统计口径：破折号算 2 字', () => {
  const s = '我想说——算了'
  assert.equal(cellCount(s), 7)
})

test('每行带正确的字符偏移', () => {
  const r = layout('甲乙丙\n丁戊', { cols: 25 })
  assert.equal(r.lines[0].start, 0)
  assert.equal(r.lines[0].end, 3)
  assert.equal(r.lines[1].start, 4)
  assert.equal(r.lines[1].end, 6)
})

test('stats 返回行数与格数', () => {
  const s = stats('一'.repeat(30), 25)
  assert.equal(s.cells, 30)
  assert.equal(s.rows, 2)
  assert.equal(s.lastLineCells, 5)
})
