import test from 'node:test'
import assert from 'node:assert/strict'
import {range} from '../src/lab/model'
import {checked} from '../src/lab/advanced/common'
import {distribute,locality,productPlan} from '../src/lab/advanced/locality'
import {
  contractionPlan,dependencePairs,parallel,partitionChains,producerConsumer,wavefront
} from '../src/lab/advanced/parallel'

const chapter={...locality,...parallel}
const lesson=(i:number)=>checked(chapter['11.'+i])

test('第 11 章的默认值、预设和各个选项均可重复播放',()=>{
  assert.deepEqual(Object.keys(chapter),range(11).map(i=>'11.'+(i+1)))
  for(const demo of Object.values(chapter).map(checked)){
    const options=demo.controls?.flatMap(c=>c.values?.map(value=>({[c.key]:value}))??[])??[]
    for(const values of [{},...options,...(demo.presets??[]).map(p=>p.params)]){
      const frames=demo.build(values)
      assert.ok(frames.length>1&&frames.every(f=>f.text&&f.title&&f.fig))
      assert.deepEqual(demo.build(values),frames)
      assert.doesNotMatch(JSON.stringify(frames),/undefined|NaN|Infinity/)
    }
  }
})

test('11.1 每个处理器的工作都首尾相接，总工作量不变',()=>{
  for(const mode of ['连续分块','循环分配','空闲先取']){
    const costs=[9,2,4,1,8,6,1]
    const {loads,tasks,total}=distribute(costs,3,mode)
    const clock=[0,0,0]
    tasks.forEach(({processor,start,cost,end},i)=>{
      assert.equal(start,clock[processor])
      assert.equal(cost,costs[i])
      if(mode==='空闲先取')assert.equal(start,Math.min(...clock))
      clock[processor]+=cost
      assert.equal(end,clock[processor])
    })
    assert.deepEqual(loads,clock)
    assert.equal(total,Math.max(...clock))
  }
})

test('11.2 三种循环和所有尺寸、行宽、容量下，每一步的部分和与 LRU 均可独立重建',()=>{
  const demo=lesson(2)
  const modes=demo.controls!.find(c=>c.key==='mode')!.values!
  for(const n of [2,3,4])for(const capacity of [2,3,4,5,6,7,8])for(const line of [1,2,3,4]){
    const plans=modes.map(mode=>{
      const frames=demo.build({mode,n:String(n),line:String(line),capacity:String(capacity)})
      const plan=productPlan(frames)!
      assert.equal(frames.length,n**3+1)
      assert.equal(plan.progress.length,n**3)
      const sums=range(n*n).map(()=>0),counts=range(n*n).map(()=>0)
      const last=new Map<string,number>()
      const resident=()=>[...last.keys()].sort((a,b)=>last.get(b)!-last.get(a)!).slice(0,capacity)
      let misses=0
      plan.progress.forEach(({i,j,k,ai,bi,ci,old,result,touches,...snapshot},step)=>{
        const fig=frames[step].fig
        assert.ok(fig.kind==='matrix')
        assert.deepEqual([ai,bi,ci],[n*i+k,n*k+j,n*i+j])
        assert.equal(fig.active[0],ai)
        assert.equal(fig.second!.active[0],bi)
        assert.equal(k,counts[ci]++)
        assert.equal(old,sums[ci])
        sums[ci]+=plan.a[ai]*plan.b[bi]
        assert.equal(result,sums[ci])
        assert.deepEqual(snapshot.sums,sums)
        assert.equal(touches.length,3)
        touches.forEach(({lineId,hit,removed,lines},s)=>{
          const before=resident()
          assert.equal(lineId,'ABC'[s]+Math.floor([ai,bi,ci][s]/line))
          assert.equal(hit,before.includes(lineId))
          assert.equal(removed,!hit&&before.length===capacity?before.at(-1):undefined)
          if(!hit)misses++
          last.set(lineId,3*step+s)
          assert.deepEqual(lines,resident())
        })
        assert.equal(snapshot.misses,misses)
      })
      assert.equal(misses,plan.misses)
      assert.deepEqual(counts,counts.map(()=>n))
      assert.deepEqual(plan.c,sums)
      return plan
    })
    for(const plan of plans){
      assert.deepEqual(plan.c,plans[0].c)
      assert.deepEqual(plan.alternatives,plans.map(({mode,misses})=>({mode,misses})))
    }
  }
})

test('11.2 奇数阶的边缘块只发出有效乘加，块内按 i、k、j 访问',()=>{
  const plan=productPlan(lesson(2).build({mode:'2×2 分块',n:'3',capacity:'2'}))!
  const order:number[][]=[]
  for(const ii of [0,2])for(const jj of [0,2])for(const kk of [0,2]){
    for(let i=ii;i<Math.min(ii+2,3);i++)for(let k=kk;k<Math.min(kk+2,3);k++)
      for(let j=jj;j<Math.min(jj+2,3);j++)order.push([i,j,k])
  }
  assert.deepEqual(plan.progress.map(p=>[p.i,p.j,p.k]),order)
  assert.deepEqual(plan.progress[0].touches.map(t=>t.lines),[['A0'],['B0','A0'],['C0','B0']])
  assert.equal(plan.progress[0].touches[2].removed,'A0')
  assert.deepEqual(plan.c,[7,8,9,11,12,13,15,16,17])
})

test('11.3–11.5 迭代域、仿射投影和跨淘汰的复用机会',()=>{
  for(const shape of ['下三角','完整方阵','上三角'])for(const mode of ['按行','按列','反对角线']){
    const frames=lesson(3).build({n:'5',shape,mode})
    assert.equal(frames.length,shape==='完整方阵'?25:15)
    const ids=frames.map(f=>f.fig.kind==='matrix'&&f.fig.active[0])
    assert.equal(new Set(ids).size,frames.length)
  }
  const projection=lesson(4).build({n:'4',u:'1 0 0',v:'0 0 1'}).at(-2)!.fig
  assert.ok(projection.kind==='matrix')
  assert.equal(projection.second!.labels!.filter(x=>x==='4').length,4)
  const reuse=lesson(5).build({source:'0 5',line:'2',capacity:'1',n:'4'})
  assert.match(reuse.at(-1)!.text,/6 次.*0 次/)
})

test('11.6–11.7 相同地址的迭代对和同核链划分都符合逐点枚举',()=>{
  for(const [a,b,c,d] of [[2,0,4,1],[3,8,2,4],[1,0,1,0],[4,0,2,2]]){
    const actual=dependencePairs(a,b,c,d,6)
    const pairs=range(6).flatMap(i=>range(6).filter(j=>a*i+b===c*j+d).map(j=>[i,j]))
    assert.deepEqual(actual.hits.map(p=>[p.i,p.j]),pairs)
  }
  for(const direction of ['左上方','上方','左方'])for(const mode of ['i − j','i','j']){
    const {chains,cross,delta}=partitionChains(5,3,direction,mode)
    assert.deepEqual(chains.flat().sort((a,b)=>a-b),range(25))
    assert.equal(cross.length===0,delta%3===0)
  }
})

test('11.8–11.9 屏障和等待消除早读，合法波前严格晚于前驱',()=>{
  const ready=[7,1,2,2]
  const sync=producerConsumer(ready,'全局屏障'),item=producerConsumer(ready,'逐项等待')
  assert.ok(producerConsumer(ready,'直接继续').stale>0)
  assert.equal(sync.stale+item.stale,0)
  assert.ok(item.total<=sync.total)
  for(const a of [-1,0,1,2])for(const b of [-1,0,1,2]){
    const {points,bad}=wavefront(4,a,b)
    assert.equal(bad.length===0,a>0&&b>0)
    assert.ok(bad.every(e=>points[e.from].time>=points[e.to].time))
  }
})

test('11.10–11.11 滚动槽保存所需相邻项，掩码和标量收尾只写有效元素',()=>{
  for(const mode of ['分离循环','分块融合','滑动窗口'])for(const tile of [2,3,5]){
    const {progress,out}=contractionPlan(9,mode,tile)
    for(const {write,i,hot,slots} of progress)assert.deepEqual(hot.map(p=>slots[p]),write?[i]:[i,i+1])
    assert.deepEqual(out,range(8).map(i=>4*i+6))
  }
  for(const mode of ['掩码执行','标量收尾'])for(const width of ['2','4','8']){
    const frames=lesson(11).build({mode,width,n:'11',lead:'2'})
    const writes=frames.slice(0,-1).flatMap(f=>f.fig.kind==='trace'?f.fig.rows[3].cells.filter(x=>x!=='—'):[])
    assert.deepEqual(writes,range(11).map(i=>String(2*(i+1)+1)))
  }
})
