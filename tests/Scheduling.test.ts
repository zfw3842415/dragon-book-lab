import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults, range, type Frame, type Values} from '../src/lab/model'
import {checked} from '../src/lab/advanced/common'
import {
  listSchedule, moduloPlan, motionPlan, pipelinePlan, priorityBlock, registerPlan, scheduling,
} from '../src/lab/advanced/scheduling'

function cases(id:string) {
  const demo=checked(scheduling[id])
  let inputs:Values[]=[{}]
  for(const c of demo.controls??[]){
    const values=c.values??range(c.max!-c.min!+1).map(i=>String(c.min!+i))
    inputs=inputs.flatMap(v=>values.map(s=>({...v,[c.key]:s})))
  }
  return inputs.map(v=>({v,frames:demo.build(v)}))
}

function table(frame:Frame) {
  if(frame.fig.kind!=='table')throw Error(frame.title)
  return frame.fig.data
}

test('第 10 章的默认输入和预设可重复播放，整章都有图解',()=>{
  assert.deepEqual(Object.keys(scheduling),['10.1','10.2','10.3','10.4','10.5'])
  for(const demo of Object.values(scheduling).map(checked)){
    for(const v of [defaults(demo),...(demo.presets??[]).map(p=>p.params)]){
      const frames=demo.build(v)
      assert.ok(frames.length>=4)
      assert.deepEqual(demo.build(v),frames)
      assert.doesNotMatch(JSON.stringify(frames),/undefined|NaN|Infinity/)
      assert.ok(frames.every(f=>f.text.length&&f.title.length))
    }
  }
})

test('10.1 流水线每一级均满足发射宽度，连续读写对齐写回与译码，错误路径不计入有效工作',()=>{
  for(const {v,frames} of cases('10.1')){
    const {lanes,starts,total,ideal,miss,raw}=pipelinePlan(v)
    assert.equal(frames.length,total)
    assert.equal(total,raw?3*(+v.n-1)+5:ideal+(miss?2:0))
    for(let i=1;i<starts.length;i++){
      if(raw)assert.equal(starts[i]+1,starts[i-1]+4)
    }
    if(miss)assert.equal(starts[2],starts[1]+3)
    frames.forEach((frame,t)=>{
      const cells=table(frame).at(-1)!
      assert.equal(cells[0],String(t+1))
      for(const s of range(5)){
        const ids=starts.flatMap((start,i)=>start+s===t?['I'+(i+1)]:[])
        assert.ok(ids.length<=lanes)
        assert.equal(ids.join(' ')||'·',cells[s+1])
      }
    })
  }
})

test('10.2 每个结果保留到最后一次读，换名只去除 WAR 和 WAW，峰值按占用区间求出',()=>{
  for(const {v,frames} of cases('10.2')){
    const {starts,span,ticks,activeAt,block,deps,peak,rename}=registerPlan(v)
    assert.equal(frames.length,ticks.length+2)
    assert.deepEqual(deps.filter(d=>d.kind!=='RAW').map(d=>d.kind).sort(),rename?[]:['WAR','WAW'])
    assert.equal(deps.filter(d=>d.kind==='RAW').length,4)
    assert.equal(starts[2],rename?(+v.width===2?0:1):starts[1]+1)
    for(const d of deps)assert.ok(starts[d.to]-starts[d.from]>=d.gap)
    assert.deepEqual(table(frames.at(-1)!),block.map(({id,writes},i)=>[id,writes,String(starts[i]+1),String(span[i]+1)]))
    assert.equal(peak,Math.max(...ticks.map((_,t)=>activeAt(t).length)))
    ticks.forEach((_,t)=>assert.equal(new Set(activeAt(t)).size,activeAt(t).length))
  }
})

test('10.3 列表调度的就绪、发射、在途、完成四组逐拍对应，比较两种优先顺序',()=>{
  for(const {v,frames} of cases('10.3')){
    const block=priorityBlock(+v.load,+v.mul)
    const critical=v.mode==='关键路径优先'
    const {ticks,starts,deps,height}=listSchedule(block,+v.width,critical,true)
    const alternative=listSchedule(block,+v.width,!critical,true)
    const label=(ids:number[])=>ids.map(i=>block[i].id).join(' ')||'·'
    assert.equal(frames.length,ticks.length+2)
    assert.equal(height[2],+v.load+2*(+v.mul)+1)
    assert.equal(ticks[0].issued[0],critical?2:0)
    assert.ok(ticks.length>=Math.max(...height))
    for(const d of deps)assert.ok(starts[d.to]-starts[d.from]>=d.gap)
    ticks.forEach(({ready,issued,busy,finished},t)=>{
      assert.ok(issued.length<=+v.width)
      assert.equal(new Set(issued.map(i=>block[i].unit)).size,issued.length)
      assert.deepEqual(table(frames[t+1]).at(-1),[String(t+1),label(ready),label(issued),label(busy),label(finished)])
      assert.deepEqual(finished,starts.flatMap((start,i)=>start+block[i].latency-1===t?[i]:[]))
    })
    const final=frames.at(-1)!.fig
    assert.ok(final.kind==='trace')
    const times=[ticks.length,alternative.ticks.length]
    assert.deepEqual(final.rows.slice(1).map(r=>+r.cells[0]),critical?times:times.reverse())
  }
})

test('10.4 投机与补偿都受语义约束，只有合法移动才计入收益',()=>{
  for(const {v,frames} of cases('10.4')){
    const {ok,h,c,up,op,baseline,moved}=motionPlan(v)
    assert.equal(h+c,100)
    assert.equal(frames.length,4)
    const graph=frames[2].fig, trace=frames[3].fig
    assert.ok(graph.kind==='graph'&&trace.kind==='trace')
    assert.deepEqual(graph.nodes.filter(n=>n.label===op).map(n=>n.id),
      ok?(up?['S']:['H','C']):(up?['H']:['S']))
    const actual=+trace.rows[2].cells[0]
    assert.equal(actual,ok?moved:baseline)
    assert.equal(baseline-actual,ok?h:0)
  }
})

test('10.5 检查所有模预约表，访存错开，跨轮加法等到上轮结果可读才发射',()=>{
  for(const {v,frames} of cases('10.5')){
    const carry=v.mode==='上轮的和'
    const {ii,earliest,offsets,starts,total}=moduloPlan(+v.n,+v.mul,+v.add,carry)
    assert.equal(ii,Math.max(2,carry?+v.add:1))
    assert.equal(frames.length,total+3)
    assert.equal(offsets[3],earliest+(earliest%ii===0?1:0))
    assert.notEqual(offsets[3]%ii,offsets[0]%ii)
    assert.deepEqual(table(frames.at(-1)!),starts.map((times,i)=>[i,...times].map(String)))
    const rows=range(total).map(t=>[String(t),'·','·','·'])
    starts.forEach((ops,i)=>{
      assert.equal(ops[0],i*ii)
      assert.equal(ops[1],ops[0]+2)
      assert.equal(ops[2],ops[1]+ +v.mul)
      assert.ok(ops[3]>=ops[2]+ +v.add)
      if(i&&carry)assert.ok(ops[2]>=starts[i-1][2]+ +v.add)
      ops.forEach((t,j)=>{
        const unit=[1,2,3,1][j]
        assert.equal(rows[t][unit],'·')
        rows[t][unit]=['LD','MUL','ADD','ST'][j]+i
      })
    })
    rows.forEach((row,t)=>assert.deepEqual(table(frames[t+2]).at(-1),row))
  }
})
