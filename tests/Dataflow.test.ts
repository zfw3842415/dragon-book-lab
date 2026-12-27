import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults, type Frame, type Values } from '../src/lab/model'
import { checked } from '../src/lab/advanced/common'
import { numberBlock, optimization, type OptimizationView } from '../src/lab/advanced/optimization'

const run=(id:string,v:Values={})=>checked(optimization[id]).build(v)
function view<K extends OptimizationView['id']>(frame:Frame,id:K){
  const item='optimizationView' in frame.fig?frame.fig.optimizationView:undefined
  assert.ok(item&&typeof item==='object'&&'id' in item&&item.id===id,frame.title)
  return item as Extract<OptimizationView,{id:K}>
}
const sorted=(xs:string[])=>[...new Set(xs)].sort()
const equalSet=(a:string[],b:string[])=>assert.deepEqual([...a].sort(),sorted(b))

test('第 9 章的所有预设和下拉选项都保留原图与可重放的算法快照',()=>{
  assert.deepEqual(Object.keys(optimization),Array.from({length:8},(_,i)=>`9.${i+1}`))
  for(const [id,demo] of Object.entries(optimization)){
    const initial=defaults(demo)
    let cases=[initial,...(demo.presets??[]).map(e=>({...initial,...e.params}))]
    for(const c of demo.controls??[])if(c.values)cases=cases.flatMap(v=>c.values!.map(x=>({...v,[c.key]:x})))
    for(const v of cases){
      const frames=run(id,v)
      assert.ok(frames.length>=2&&frames.length<32,id)
      assert.deepEqual(frames,run(id,v))
      for(const frame of frames){
        view(frame,id as OptimizationView['id'])
        assert.ok(frame.title&&frame.text)
        assert.doesNotMatch(JSON.stringify(frame),/NaN|Infinity|undefined/)
        const f=frame.fig
        if(f.kind==='graph'){
          const names=new Set(f.nodes.map(n=>n.id))
          for(const e of f.edges)assert.ok(names.has(e.from)&&names.has(e.to))
        }else if(f.kind==='table')assert.ok(f.data.every(r=>r.length===f.head.length))
        else if(f.kind==='trace')assert.ok(f.rows.length>0)
        else assert.fail('意外的图形类型')
      }
    }
  }
})

test('9.1 覆盖、保留副本和反向删除保持出口值',()=>{
  const examples=[
    ...optimization['9.1'].presets!.map(x=>x.params.source),
    'x = x','x = a - b\ny = b - a\nz = x - y',
    'x = 4\ny = x\nx = x + 1\nz = y + x',
    'x = 99 + x\nx = x + 9\ny = x * a\nz = y * b'
  ]
  for(const source of examples){
    const {input,numbered,keep,output}=numberBlock(source)
    for(const a of [-3,0,2,4]){
      function evaluate(lines:typeof input) {
        const env:Record<string,number>={a,b:a+2,x:a-1}
        for(const {dest,args,op} of lines){
          const [l,r]=args.map(s=>/^\d+$/.test(s)?Number(s):env[s])
          env[dest]=op==='+'?l+r:op==='-'?l-r:op==='*'?l*r:l
        }
        return env[output]
      }
      assert.equal(evaluate(input),evaluate(numbered.filter((_,i)=>keep[i]).map(x=>x.changed)))
    }
    const frames=run('9.1',{source})
    const final=view(frames.at(-1)!,'9.1')
    assert.equal(final.final,true)
    assert.deepEqual(final.block.keep,keep)
  }
})

test('9.2 九种分析逐步应用正确的传递方程，并收敛至与同步迭代相同的不动点',()=>{
  for(const mode of ['到达定值','可用表达式','活跃变量'])for(const body of ['a = y','t = y','x = y']){
    const states=run('9.2',{mode,body}).map(f=>view(f,'9.2'))
    const {live,available,blocks:initial}=states[0]
    assert.deepEqual(live?initial[3].output:initial[0].input,live?['z']:[])
    const from=live?[[1],[2,3],[1],[]]:[[],[0,2],[1],[1]]
    function apply(i:number,xs:string[][]) {
      const {gen,kill}=initial[i]
      const arriving=from[i].map(j=>xs[j])
      const meet=arriving.length===0?live?['z']:[]:
        available?arriving[0].filter(x=>arriving.every(s=>s.includes(x))):sorted(arriving.flat())
      return {meet,value:sorted([...meet.filter(x=>!kill.includes(x)),...gen])}
    }
    const produced=(s:typeof initial)=>s.map(b=>live?b.input:b.output)
    let xs=produced(initial)
    for(let i=0;i<16;i++)xs=xs.map((_,j)=>apply(j,xs).value)
    for(let index=1;index<states.length-1;index++){
      const {blocks,focus,before,round}=states[index]
      const prev=states[index-1].blocks
      assert.equal(round,Math.ceil(index/4))
      assert.equal(focus,live?3-(index-1)%4:(index-1)%4)
      assert.deepEqual(before,produced(prev)[focus])
      for(let i=0;i<4;i++){
        const b=blocks[i]
        assert.deepEqual(b.sources,from[i])
        if(i===focus){
          const {meet,value}=apply(i,produced(prev))
          equalSet(b.meet,meet)
          equalSet(b.value,value)
          equalSet(b.input,live?value:meet)
          equalSet(b.output,live?meet:value)
        }else{
          assert.deepEqual(b.input,prev[i].input)
          assert.deepEqual(b.output,prev[i].output)
        }
      }
    }
    const final=states.at(-1)!
    assert.equal(final.phase,'fixed')
    assert.deepEqual(produced(final.blocks),xs)
    for(const b of final.blocks){
      equalSet(live?b.output:b.input,b.meet)
      equalSet(live?b.input:b.output,b.value)
    }
    if(available)assert.equal(final.blocks[3].input.includes('a+b'),body!=='a = y')
    if(!live&&!available)assert.equal(final.blocks[2].output.includes('A'),body!=='x = y')
  }
})

test('9.3 八元素格的每对操作数都能沿覆盖边到达交汇结果',()=>{
  const keys=['-','a','b','c','ab','ac','bc','abc']
  for(const mode of ['必然成立','可能成立'])for(const a of keys)for(const b of keys){
    const f=run('9.3',{mode,source:a+' '+b})[2]
    const state=view(f,'9.3')
    const expected=[...'abc'].filter(x=>state.must?a.includes(x)&&b.includes(x):a.includes(x)||b.includes(x)).join('')||'∅'
    assert.equal(state.acc,expected)
    const fig=f.fig
    assert.ok(fig.kind==='graph')
    assert.equal(fig.edges.length,12)
    for(const k of [state.prior,state.other]){
      const reached=new Set([k])
      for(let i=0;i<3;i++)for(const e of fig.edges)if(reached.has(e.from))reached.add(e.to)
      assert.ok(reached.has(expected))
    }
  }
})

test('9.4 区分变量交汇和保留路径配对的结果，包括负数与两支相等的情况',()=>{
  for(const mode of ['x + y','x − y','x × y']){
    for(const [x,y,u,v] of [[2,5,3,4],[7,2,7,2],[-99,-99,99,99],[3,4,2,6],[1,2,1,3]]){
      const f=run('9.4',{mode,up:`${x} ${y}`,down:`${u} ${v}`})
      const d=view(f[4],'9.4')
      const value=(x:number,y:number)=>mode.includes('+')?x+y:mode.includes('×')?x*y:x-y
      const p=value(x,y),q=value(u,v)
      assert.equal(d.before,p===q?String(p):'NAC')
      assert.equal(d.after,x===u&&y===v?String(p):'NAC')
      assert.deepEqual(f.map(r=>view(r,'9.4').k),[0,1,2,3,4])
    }
  }
})

test('9.5 只在必要时拆边，旁路的代价保持不变',()=>{
  for(const mode of ['值仍有效','改写 a','两支已算'])for(const [a,b,c] of [[60,25,15],[0,0,1],[1,0,0],[9,999,998]]){
    const frames=run('9.5',{mode,source:[a,b,c].join(' ')})
    const d=view(frames[3],'9.5')
    assert.equal(d.old,2*a+b+(d.both?b+c:0))
    assert.equal(d.cost,d.kills?d.old:a+b+(d.both?c:0))
    for(const [i,{fig}] of frames.entries()){
      assert.ok(fig.kind==='graph')
      assert.equal(fig.nodes.some(n=>n.id==='K'),i>=2&&d.split)
    }
  }
})

test('9.6 通过移除结点后的可达性独立核对支配集合和回边',()=>{
  for(const mode of ['嵌套循环','单层循环','双入口环']){
    const states=run('9.6',{mode}).map(f=>view(f,'9.6'))
    const {sets,names,edges}=states.at(-1)!
    for(const removed of names){
      const reached=new Set(removed==='E'?[]:['E'])
      for(let i=0;i<names.length;i++)for(const [a,b] of edges)if(reached.has(a)&&b!==removed)reached.add(b)
      names.forEach((n,i)=>assert.equal(sets[i].includes(removed),!reached.has(n)))
    }
    const back=edges.filter(([a,b])=>sets[names.indexOf(a)].includes(b))
    assert.deepEqual(states.filter(s=>s.back).map(s=>s.back),back)
    assert.equal(back.length,mode==='嵌套循环'?2:mode==='单层循环'?1:0)
  }
})

test('9.7 区域传递保留最后一次写入，零次循环另保留所有入口定义',()=>{
  for(const mode of ['零次或多次','至少一次','恰好一次'])for(const source of ['x','x x x','x y x','x y z y z x']){
    const states=run('9.7',{mode,source}).map(x=>view(x,'9.7'))
    for(const {count,gen,kill,ids} of states){
      const writes=ids.slice(0,count)
      equalSet(gen,writes.filter((v,i)=>!writes.slice(i+1).some(w=>w[0]===v[0])))
      assert.ok(kill.every(v=>!gen.includes(v)))
    }
    const end=states.at(-1)!
    assert.ok(end.exit?.stop)
    const retain=end.incoming.filter(x=>mode==='零次或多次'||!source.includes(x[0]))
    equalSet(end.exit.next,[...retain,...end.gen])
  }
})

test('9.8 正负步长和零增量的递推均与逐次代入一致',()=>{
  for(const start of ['2 3','30 -30','-4 0'])for(const coeff of ['30 -30','-30 30','0 7']){
    const frames=run('9.8',{start,coeff,n:'9'})
    for(const [j,f] of frames.entries()){
      const {k,first,delta,a,b,init,d}=view(f,'9.8')
      assert.equal(k,j-2)
      if(k>=0)assert.equal(first+k*delta,a*(init+k*d)+b)
    }
  }
})
