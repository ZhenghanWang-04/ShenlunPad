import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDoc, serializeDoc, parseOpenLine, openLineOf, toPlain, questionsToBlocks } from '../src/lib/doc.js'

test('解析材料 / 题目 / 格纸三种块', () => {
  const src = `:::material 材料一
正文甲
正文乙
:::

:::prompt 第一题
请概括问题，不超过 200 字。
:::

:::grid cols=25 chars=200 第一题
答案
:::`
  const b = parseDoc(src)
  assert.equal(b.length, 3)
  assert.equal(b[0].type, 'material')
  assert.equal(b[0].title, '材料一')
  assert.deepEqual(b[0].lines, ['正文甲', '正文乙'])
  assert.equal(b[1].type, 'prompt')
  assert.equal(b[2].type, 'grid')
  assert.equal(b[2].attrs.chars, 200)
  assert.equal(b[2].title, '第一题')
})

test('存盘往返不丢内容', () => {
  const src = `:::material 材料一
第一段

第二段
:::

:::grid cols=25 chars=1000 大作文
写好了
:::`
  assert.equal(serializeDoc(parseDoc(src)), src)
})

test('块参数解析', () => {
  const o = parseOpenLine(':::grid cols=30 chars=1200 大作文')
  assert.equal(o.kind, 'grid')
  assert.equal(o.attrs.cols, 30)
  assert.equal(o.attrs.chars, 1200)
  assert.equal(o.title, '大作文')
})

test('没有块的纯文本当成材料', () => {
  const b = parseDoc('就是一段普通文字\n第二行')
  assert.equal(b.length, 1)
  assert.equal(b[0].type, 'material')
  assert.deepEqual(b[0].lines, ['就是一段普通文字', '第二行'])
})

test('openLineOf 生成合法行', () => {
  assert.equal(openLineOf('grid', { attrs: { cols: 25, chars: 200 }, title: '第一题' }), ':::grid cols=25 chars=200 第一题')
  assert.equal(openLineOf('material', { title: '材料二' }), ':::material 材料二')
})

test('粘贴清洗：去掉 Markdown 记号', () => {
  assert.equal(toPlain('## 标题\n**重点**和==高亮=='), '标题\n重点和高亮')
})

test('section 块往返保存：目录树不丢', () => {
  const src = `:::section 一、【概括题模块】
:::

:::material 材料1
正文
:::

:::prompt 1.概括对策1
题目
:::

:::grid cols=25 chars=250 1.概括对策1
:::`
  const blocks = parseDoc(src)
  assert.equal(blocks[0].type, 'section')
  assert.equal(blocks[0].title, '一、【概括题模块】')
  assert.equal(serializeDoc(blocks), src)
})

test('AI 结果 → 块：章节、材料、题目、格数', () => {
  const res = {
    questions: [
      {
        title: '1.概括对策1',
        question: '请概括举措。',
        requirements: ['全面准确', '分条列出'],
        materials: [{ label: '材料1', text: '正文甲' }],
        capacity: 250,
        section: '概括题模块',
      },
      {
        title: '2.概括对策2',
        question: '请再概括。',
        requirements: [],
        materials: [],
        capacity: 300,
        section: '概括题模块',
      },
    ],
  }
  const blocks = questionsToBlocks(res)
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['section', 'material', 'prompt', 'grid', 'prompt', 'grid'],
  )
  assert.equal(blocks[0].title, '概括题模块')
  assert.equal(blocks[3].attrs.chars, 250)
  assert.equal(blocks[5].attrs.chars, 300)
  // 只有第一个章节插一次 section
  assert.equal(blocks.filter((b) => b.type === 'section').length, 1)
})
