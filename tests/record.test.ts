import test from 'node:test'
import assert from 'node:assert/strict'
import {allQuestions,sections} from '../src/course'
import {
  createRecordStore,emptyRecord,entry,fields,membership,mergeImport,normalizeRecord,storeName,validAnswer,visit,
  type RecordBook
} from '../src/lib/record'

const q1=allQuestions[0].key, q2=allQuestions[1].key
function memory(seed?:Partial<RecordBook>) {
  return {
    raw:seed?JSON.stringify({...emptyRecord(),...seed}):null as string|null,
    readable:true,writable:true,writes:0,
    getItem(key:string){
      if(key!=='dragon-study-v1'||!this.readable) throw Error('read denied')
      return this.raw
    },
    setItem(key:string,value:string){
      if(key!=='dragon-study-v1'||!this.writable) throw Error('write denied')
      this.raw=value
      this.writes++
    },
    read():RecordBook{return JSON.parse(this.raw!)}
  }
}

test('旧记录沿用原键和字段，每题只接收实际存在的选项编号',()=>{
  assert.equal(storeName,'dragon-study-v1')
  for(const {q,key} of allQuestions) {
    assert.equal(validAnswer(key,0),true)
    assert.equal(validAnswer(key,q[1].length-1),true)
    assert.equal(validAnswer(key,q[1].length),false)
  }
  for(const bad of [-1,.5,7,allQuestions[0].q[1].length]) {
    const imported=normalizeRecord({done:['1.1','1.1','不存在'],answers:{[q1]:bad,[q2]:0,'404-0':1}})
    assert.deepEqual(imported.done,['1.1'])
    assert.deepEqual(imported.answers,{[q2]:0})
    assert.equal(imported.answers[q1],undefined)
  }
  const valid={...emptyRecord(),answers:{[q1]:1,[q2]:0},saved:['1.2'],reduced:true,notes:{'1.2':'保留我'}}
  assert.deepEqual(normalizeRecord(JSON.parse(JSON.stringify(valid))),valid)
})

test('拒绝伪记录、错误的 done/answers 容器和成员类型',()=>{
  for(const bad of [null, [], {}, {done:[]}, {answers:{}},
    ...[null,'1.1',false,{},[1],['1.1',{}]].map(done=>({done,answers:{}})),
    ...[null,0,[],false,'', {[q1]:'0'}, {[q1]:null}].map(answers=>({done:[],answers}))
  ])assert.throws(()=>normalizeRecord(bad),/学习记录/)
})

test('甲保存笔记后，尚未收到事件的乙切换章节，笔记、答案、书签和进度都保留',()=>{
  const disk=memory(),a=createRecordStore(()=>disk),b=createRecordStore(()=>disk)
  a.edit(entry('notes','2.1','左结合'))
  assert.deepEqual(b.getSnapshot().data.notes,{})
  b.edit(visit('2.4'))
  assert.equal(disk.read().notes['2.1'],'左结合')
  a.edit(entry('marks','2.1',5))
  b.edit(entry('answers',q1,0))
  a.edit(membership('saved','2.2',true))
  b.edit(entry('notes','2.4','预测分析'))
  assert.deepEqual(disk.read(),{
    ...emptyRecord(),last:'2.4',recent:['2.4'],marks:{'2.1':5},answers:{[q1]:0},
    saved:['2.2'],notes:{'2.1':'左结合','2.4':'预测分析'}
  })
  const writes=disk.writes
  let notifications=0
  const stop=a.subscribe(()=>notifications++)
  a.refresh(); b.refresh(); a.refresh(); b.refresh()
  assert.equal(notifications,1)
  stop()
  assert.equal(disk.writes,writes)
  assert.deepEqual(a.getSnapshot().data,b.getSnapshot().data)
  assert.deepEqual(a.getSnapshot().data,disk.read())
})

test('清空笔记、取消收藏、撤销完成、删除答案后，旧标签的其他改动不会让它们复活',()=>{
  const disk=memory({done:['1.1'],saved:['1.1'],notes:{'1.1':'old'},answers:{[q1]:1}})
  const a=createRecordStore(()=>disk), b=createRecordStore(()=>disk)
  const stale=b.getSnapshot().data
  a.edit(entry('notes','1.1',''))
  a.edit(entry('answers',q1,undefined))
  a.edit(membership('saved','1.1',false))
  a.edit(membership('done','1.1',false))
  a.edit(fields(a.getSnapshot().data,{font:1.2}))
  b.edit(fields(stale,{
    ...stale,notes:{...stale.notes,'1.2':'new'},done:['1.2',...stale.done],saved:['1.2',...stale.saved],
    answers:{...stale.answers,[q2]:0},speed:1.5
  }))
  assert.deepEqual(disk.read(),{...emptyRecord(),done:['1.2'],saved:['1.2'],notes:{'1.1':'','1.2':'new'},
    answers:{[q2]:0},font:1.2,speed:1.5})
  disk.raw=null
  const writes=disk.writes
  b.refresh()
  assert.deepEqual(b.getSnapshot().data,emptyRecord())
  assert.equal(disk.writes,writes)
  a.edit(visit('2.3'))
  assert.deepEqual(disk.read(),{...emptyRecord(),last:'2.3',recent:['2.3']})
})

test('导入以合并时的本地记录为准，空白笔记可以补齐，最近学习最多 18 节',()=>{
  const order=sections.slice(0,26).map(s=>s.id)
  const disk=memory({notes:{'1.2':''},recent:order.slice(0,11),done:['1.1'],speed:2})
  const a=createRecordStore(()=>disk),b=createRecordStore(()=>disk)
  const imported=normalizeRecord({saved:['1.1'],done:['1.1','1.2'],notes:{'1.1':'导入','1.2':'补齐'},
    answers:{[q1]:2,[q2]:1},marks:{'1.1':8,'1.2':7},recent:order.slice(10),speed:1})
  a.edit(entry('notes','1.1','另一个标签刚保存'))
  a.edit(entry('answers',q1,0))
  a.edit(entry('marks','1.1',4))
  b.edit(current=>mergeImport(current,imported))
  assert.deepEqual(disk.read(),{...emptyRecord(),notes:{'1.1':'另一个标签刚保存','1.2':'补齐'},speed:2,
    saved:['1.1'],done:['1.1','1.2'],recent:order.slice(0,18),answers:{[q1]:0,[q2]:1},marks:{'1.1':4,'1.2':7}})
})

test('损坏或不可读的记录不会由空白进度覆盖，内存改动仍可导出',()=>{
  for(const raw of ['','{bad','null','{"done":[],"answers":[]}',JSON.stringify({...emptyRecord(),notes:{'1.2':'原笔记'}})]) {
    const disk=memory()
    disk.raw=raw
    disk.readable=!raw.includes('原笔记')
    const tab=createRecordStore(()=>disk)
    assert.equal(tab.getSnapshot().blocked,true)
    let notifications=0
    const off=tab.subscribe(()=>notifications++)
    tab.edit(visit('2.7'))
    tab.edit(entry('notes','2.7','临时记录'))
    tab.flush()
    assert.equal(disk.raw,raw)
    assert.equal(disk.writes,0)
    assert.equal(tab.getSnapshot().data.notes['2.7'],'临时记录')
    assert.ok(notifications>=2)
    off()
    disk.readable=true
    disk.raw=JSON.stringify({...emptyRecord(),notes:{'1.2':'原笔记'}})
    tab.flush()
    assert.deepEqual(disk.read().notes,{'1.2':'原笔记','2.7':'临时记录'})
    assert.equal(tab.getSnapshot().blocked,false)
  }
})

test('写入配额恢复后，重新读取别的标签的改动，只补写尚未持久化的字段',()=>{
  const disk=memory()
  const a=createRecordStore(()=>disk),b=createRecordStore(()=>disk)
  disk.writable=false
  a.edit(entry('notes','1.1','草稿'),'notes:1.1')
  a.edit(entry('notes','1.1','保存稿'),'notes:1.1')
  assert.equal(a.getSnapshot().blocked,true)
  disk.writable=true
  b.edit(entry('notes','2.1','另一份'))
  a.refresh()
  assert.equal(disk.writes,1)
  assert.deepEqual(a.getSnapshot().data.notes,{'1.1':'保存稿','2.1':'另一份'})
  a.edit(visit('2.2'))
  assert.equal(disk.writes,2)
  assert.equal(a.getSnapshot().blocked,false)
  assert.deepEqual(disk.read().notes,{'1.1':'保存稿','2.1':'另一份'})
})

test('并发修改在锁内读取最新值，等待时收到同步通知不会丢失本标签的编辑',()=>{
  const disk=memory(), queue:(()=>void)[]=[]
  const lock=async(write:()=>void)=>{queue.push(write)}
  const a=createRecordStore(()=>disk,lock),b=createRecordStore(()=>disk,lock)
  a.edit(entry('notes','1.1','甲'))
  b.edit(visit('3.1'))
  b.edit(entry('marks','3.1',2),'marks:3.1')
  b.edit(entry('marks','3.1',9),'marks:3.1')
  assert.equal(queue.length,2)
  assert.equal(disk.writes,0)
  assert.equal(b.getSnapshot().data.marks['3.1'],9)
  queue.shift()!()
  b.refresh()
  assert.equal(b.getSnapshot().data.notes['1.1'],'甲')
  assert.equal(b.getSnapshot().data.last,'3.1')
  queue.shift()!()
  assert.equal(disk.writes,2)
  assert.deepEqual(disk.read(),{...emptyRecord(),notes:{'1.1':'甲'},last:'3.1',recent:['3.1'],marks:{'3.1':9}})
  a.edit(entry('answers',q1,1))
  a.flush()
  queue.shift()!()
  assert.equal(disk.writes,3)
  assert.equal(disk.read().answers[q1],1)
})

test('锁管理器不可用时仍会在写入前读取最新值',async()=>{
  const disk=memory()
  const a=createRecordStore(()=>disk,async()=>{throw Error('denied')})
  a.edit(entry('notes','1.1','甲'))
  const b=createRecordStore(()=>disk)
  b.edit(visit('2.2'))
  await Promise.resolve()
  assert.equal(disk.read().last,'2.2')
  assert.equal(disk.read().notes['1.1'],'甲')
})
