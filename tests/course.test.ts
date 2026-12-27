import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {allQuestions,allTopics,chapters,plan,sections,summaries,pdfPage} from '../src/course'
import type {Inquiry} from '../src/course/inquiry'
import {registry,defaults} from '../src/lab'
import {shuffledOrder} from '../src/lib/order'

test('印刷目录中的 12 章、两篇附录和 106 节全部可达',()=>{
  assert.equal(chapters.length,14)
  assert.equal(sections.length,106)
  assert.equal(allTopics.length,477)
  assert.equal(new Set(allTopics.map(([id])=>id)).size,allTopics.length)
  assert.equal(new Set(sections.map(s=>s.id)).size,sections.length)
  assert.equal(pdfPage(1),17)
  assert.equal(pdfPage(631),647)
  for(const [index,ch] of chapters.entries()){
    const expected=plan[index][5].split('|')
    assert.deepEqual(ch.sections.map(s=>s.title),expected,'第 '+ch.id+' 章的节标题')
    const meta=summaries[ch.id]
    assert.ok(meta.takeaways.length&&meta.reading)
    for(const [i,s] of ch.sections.entries()){
      assert.equal(s.id,ch.id+'.'+(i+1))
      const end=ch.sections[i+1]?.page??ch.end
      assert.ok(s.page>=ch.page&&s.page<=end,s.id)
      assert.ok(s.lead&&s.example.code&&s.example.title&&s.example.explain,s.id)
      assert.ok(s.topics.length>0&&s.quiz.length>0,s.id)
      for(const [id,title,page,explain,example] of s.topics){
        assert.ok(id===s.id||id.startsWith(s.id+'.'),id)
        assert.ok(page>=s.page&&page<=end,id+' 第 '+page+' 页')
        assert.ok(title.trim()&&explain.trim()&&example.trim(),id)
      }
      if(s.exercise)assert.ok(s.exercise[1]>=s.page&&s.exercise[1]<=end,s.id+' 的习题页')
    }
  }
  assert.equal(sections.filter(s=>s.exercise).length,81)
  assert.equal(Object.values(summaries).filter(m=>m.summary).length,12)
  assert.equal(Object.values(summaries).filter(m=>m.references).length,11)
})
test('293 道测验的题号、选项及解析完整，重排不改变正确答案',()=>{
  assert.equal(allQuestions.length,293)
  assert.equal(new Set(allQuestions.map(item=>item.key)).size,allQuestions.length)
  for(const {key,q:[title,options,why]} of allQuestions){
    assert.ok(title.trim()&&why.trim()&&options.every(s=>s.trim()),key)
    assert.equal(options.length,3,key)
    assert.equal(new Set(options).size,options.length,key)
    const order=shuffledOrder(options.length,key+title)
    assert.deepEqual([...order].sort(),[0,1,2])
    assert.deepEqual(shuffledOrder(options.length,key+title),order)
  }
})
test('每节预测任务的演示参数、起点、验证终点和推理均有效',()=>{
  let steps=0
  for(const ch of chapters){
    const set:Record<string,Inquiry>=JSON.parse(readFileSync(new URL('../src/course/inquiries/'+ch.id+'.json',import.meta.url),'utf8'))
    assert.deepEqual(Object.keys(set).sort(),ch.sections.map(s=>s.id).sort())
    for(const [id,q] of Object.entries(set)){
      const demo=registry[id]
      const args=defaults(demo)
      for(const field of Object.keys(q.params))assert.ok(Object.hasOwn(args,field),id+' 的参数 '+field)
      const frames=demo.build({...args,...q.params})
      assert.ok(q.start>=0&&q.end>q.start&&q.end<frames.length&&frames[q.start]&&frames[q.end],id)
      assert.ok(q.why.trim()&&q.task.trim()&&q.watch.trim()&&q.options.every(s=>s.trim()),id)
      assert.equal(new Set(q.options).size,3,id)
      steps+=demo.build(args).length
    }
  }
  assert.ok(steps>=1000)
  console.log('默认演示的总步数',steps)
})
