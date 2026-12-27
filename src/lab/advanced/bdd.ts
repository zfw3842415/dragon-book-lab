import {ensure,input,range,select,step,table,type Demo,type Edge} from '../model'
import {arc,graph,point,set,uniq} from './common'

const variables=['a','b','c','d'],objects=['H','K']
const orders=['变量优先','对象优先','交错判断']
type Bit='v₁'|'v₀'|'h'
const orderings:Bit[][]=[['v₁','v₀','h'],['h','v₁','v₀'],['v₁','h','v₀']]
type Decision={level:number;low:number;high:number}
type BddViewNode={
  key:string; level:number; label:string; prefix?:string; tuple?:string
  // The canonical reference this unreduced node will collapse to.
  result:number; children?:[string,string]
}
const ref=(id:number)=>id<2?String(id):'#'+id
const binary=(x:number,digits:number)=>x.toString(2).padStart(digits,'0')
const tuple=(k:number)=>variables[k>>1]+objects[k&1]
const bitIndex:Record<Bit,number>={'v₁':2,'v₀':1,h:0}

export function buildBdd(relation:string[],orderMode:string) {
  const order=orderings[orders.indexOf(orderMode)]
  const decide=(k:number,level:number)=>(k>>bitIndex[order[level]])&1
  const bits=(k:number)=>order.map((_,level)=>decide(k,level)).join('')
  const decisions=new Map<number,Decision>()
  const unique=new Map<string,number>()
  function make(level:number,low:number,high:number) {
    if(low===high)return low
    const key=`${level}/${low}/${high}`
    const old=unique.get(key)
    if(old!==undefined)return old
    const id=decisions.size+2
    decisions.set(id,{level,low,high})
    unique.set(key,id)
    return id
  }
  function levelOf(id:number) {return decisions.get(id)?.level??order.length}
  const leaves=range(8).sort((a,b)=>Number(bits(a))-Number(bits(b)))
  const layers:{level:number;rows:string[][]}[]=[]
  const byPrefix=new Map<string,number>()
  const originals=new Set<string>()
  let children=leaves.map(k=>Number(relation.includes(tuple(k))))
  for(let level=order.length-1;level>=0;level--){
    const rows:string[][]=[]
    children=range(children.length/2).map(i=>{
      const low=children[2*i],high=children[2*i+1]
      const count=decisions.size
      const id=make(level,low,high)
      const action=low===high?'跳过':decisions.size===count?'共享':'新建'
      const prefix=level?binary(i,level):''
      byPrefix.set(prefix,id)
      if(action==='新建')originals.add(prefix)
      rows.push([prefix||'ε',ref(low),ref(high),action,ref(id)])
      return id
    })
    layers.push({level,rows})
  }
  const root=children[0]
  const cache=new Map<string,number>()
  /** Apply OR to two ordered graphs, splitting on the earliest remaining bit. */
  function either(a:number,b:number):number {
    if(a===1||b===1)return 1
    if(a===0||a===b)return b
    if(b===0)return a
    const key=`${Math.min(a,b)},${Math.max(a,b)}`
    const cached=cache.get(key)
    if(cached!==undefined)return cached
    const level=Math.min(levelOf(a),levelOf(b))
    const split=(id:number,branch:'low'|'high')=>levelOf(id)===level?decisions.get(id)![branch]:id
    const child=(branch:'low'|'high')=>either(split(a,branch),split(b,branch))
    const out=make(level,child('low'),child('high'))
    cache.set(key,out)
    return out
  }
  const quantified=new Map<number,number>()
  function existsHeap(id:number):number {
    if(id<2)return id
    const prev=quantified.get(id)
    if(prev!==undefined)return prev
    const {level,low,high}=decisions.get(id)!
    const result=order[level]==='h'?either(low,high):make(level,existsHeap(low),existsHeap(high))
    quantified.set(id,result)
    return result
  }
  const projection=existsHeap(root)
  function lookup(id:number,k:number) {
    const path:{from:number;to:number;choice:number;name:Bit}[]=[]
    while(id>=2){
      const {level,low,high}=decisions.get(id)!
      const choice=decide(k,level)
      const to=choice?high:low
      path.push({from:id,to,choice,name:order[level]})
      id=to
    }
    return {result:id,path}
  }
  function reachable(id:number) {
    const seen=new Set([id])
    for(const i of seen){
      const branch=decisions.get(i)
      if(branch){seen.add(branch.low);seen.add(branch.high)}
    }
    return [...seen]
  }
  // Keep the untouched upper tree connected to the reduced subgraphs below the cut.
  // The first occurrence retains its identity so its incoming edges can be rerouted.
  function diagram(cut:number,project=false) {
    const nodes=new Map<string,BddViewNode>()
    function canonical(id:number):string {
      const key=ref(id)
      if(nodes.has(key))return key
      const branch=decisions.get(id)
      const node:BddViewNode={key,level:levelOf(id),label:branch?order[branch.level]:key,result:id}
      nodes.set(key,node)
      if(branch)node.children=[canonical(branch.low),canonical(branch.high)]
      return key
    }
    function expand(prefix:string):string {
      const level=prefix.length
      if(level===order.length){
        const k=leaves[parseInt(prefix,2)]
        const key='leaf'+prefix,result=Number(relation.includes(tuple(k)))
        nodes.set(key,{key,level,label:ref(result),result,prefix,tuple:tuple(k)})
        return key
      }
      const result=byPrefix.get(prefix)!
      if(level>=cut)return canonical(result)
      const key=originals.has(prefix)?ref(result):'prefix'+prefix
      const node:BddViewNode={key,level,label:order[level],result,prefix}
      nodes.set(key,node)
      node.children=[expand(prefix+'0'),expand(prefix+'1')]
      return key
    }
    const entry=project?canonical(projection):expand('')
    return {entry,nodes}
  }
  return {decisions,root,projection,lookup,reachable,levelOf,bits,layers,order,diagram,quantified}
}

const valid=(v:string)=>/^[a-d][HK]$/.test(v)

export const bdd:Demo={
  title:'把指向关系压进一张二分决策图',
  controls:[select('判定位次序',orders),input('指向关系','aH aK bK cH',
    '每个元组由变量 a 至 d 和对象 H 或 K 组成。用空格隔开，空关系写 -。'),
    input('查询元组','bH','例如 bH，查询 b 是否指向 H。','query',4)],
  presets:[{label:'共享子图',params:{source:'aH bK cH dK',query:'bH'}},
    {label:'对象位可消去',params:{source:'aH aK cH cK',query:'cK'}},
    {label:'投影后恒真',params:{source:'aH bK cH dH dK',query:'dH'}}],
  how:'变量 a、b、c、d 依次编码为 00、01、10、11，对象 H、K 编码为 0、1。固定判定位次序后自底向上约简，逐位查询，再把对象列投影掉。虚线走 0，实线走 1。',
  build:({source,mode,query})=>{
    const tuples=source==='-'?[]:uniq(source.split(/[\s,，]+/))
    ensure(tuples.every(valid),'每个元组应为 aH、bK 等两字符组合，变量限 a 至 d，对象限 H、K。空关系写 -。')
    ensure(valid(query),'请只输入一个要查询的元组，如 bH 或 cK。')
    const q=variables.indexOf(query[0])*2+objects.indexOf(query[1])
    const {decisions,root,projection,lookup,reachable,levelOf,bits,layers,order}=buildBdd(tuples,mode)
    const {result,path}=lookup(root,q)
    const orderText=order.join(' → ')
    const decisionCount=(id:number)=>reachable(id).filter(x=>x>=2).length
    function picture(start:number,focus:number,at:number,footer:string) {
      const ids=reachable(start)
      const levels=uniq(ids.map(levelOf)).sort((a,b)=>a-b)
      const column=(id:number)=>levels.indexOf(levelOf(id))
      const entries=ids.map(id=>{
        const layer=ids.filter(v=>levelOf(v)===levelOf(id)).sort((a,b)=>a-b)
        const x=levels.length===1?50:10+80*column(id)/(levels.length-1)
        const y=layer.length===1?46:23+48*layer.indexOf(id)
        return {...point(String(id),x,y,id<2?String(id):order[levelOf(id)],id<2?undefined:ref(id)),
          active:focus===id,final:id<2,done:at>=0&&path.slice(0,at).some(s=>s.from===id)}
      })
      const edges:Edge[]=ids.flatMap(id=>{
        const fork=decisions.get(id)
        if(!fork)return []
        return [fork.low,fork.high].map((target,b)=>{
          const src=entries.find(e=>e.id===String(id))!
          const dst=entries.find(e=>e.id===String(target))!
          const skip=column(target)-column(id)>1
          const bend=skip?(dst.y+src.y>=94?1:-1)*(src.y===dst.y&&src.y!==46?82:145):0
          return {...arc(String(id),String(target),undefined,bend),dashed:!b,
            active:at>=0&&path.slice(0,at+1).some(s=>s.from===id&&s.to===target)}
        })
      })
      return graph(entries,edges,'虚线走 0 · 实线走 1 · 双框为终点',footer)
    }
    const frames=[
      step('把每个元组写成位串',`按 ${orderText} 的次序读位。输入关系含 ${tuples.length} 个不同元组，查询 ${query} 时要读的位串为 ${bits(q)}。`,
        table(['变量','变量码','H · 位串','取值','K · 位串','取值'],variables.map((v,i)=>
          [v,binary(i,2),...objects.flatMap((h,j)=>[bits(i*2+j),tuples.includes(v+h)?'1':'0'])]),
          undefined,`判定位次序 ${orderText}`,'关系中存在的元组取 1，其余取 0',[[q>>1,(q&1)?5:3]]))
    ]
    for(const {level,rows} of layers){
      const skipped=rows.filter(r=>r[3]==='跳过').length,reused=rows.filter(r=>r[3]==='共享').length
      frames.push(step(`约简 ${order[level]} 层`,
        `两个分支相同可跳过判断，同层分支完全一致可共享结点。本层跳过 ${skipped} 次，共享 ${reused} 次，新建 ${rows.length-skipped-reused} 个结点。`,
        table(['已读前缀','0 分支','1 分支','操作','结果'],rows,undefined,orderText,'# 表示结点编号，0 和 1 是终点，ε 为空前缀')))
    }
    frames.push(step('从根结点开始查询',`完整三层二叉判定树有 7 个内部结点。约简后只需 ${decisionCount(root)} 个。没有出现在路径上的位不会影响本次答案。`,
      picture(root,root,-1,`查询 ${query} · ${orderText} = ${bits(q)}`)))
    path.forEach(({from,to,choice,name},i)=>{
      frames.push(step(`检查 ${name} = ${choice}`,`在 ${ref(from)} 沿${choice?'实线':'虚线'}到达 ${ref(to)}。`+
        (to<2?'已经到达终点。':`下一次判定 ${order[levelOf(to)]}。`),
        picture(root,to,i,`${query} · ${orderText} = ${bits(q)}`)))
    })
    frames.push(step(`${query} ${result?'属于':'不属于'}指向关系`,
      `终点为 ${result}。改变判定位次序会影响图的形状，成员查询的结果保持不变。`,
      picture(root,result,path.length,`到达终点 ${result} · 本次实际检查 ${path.length} 个位`)))
    const kept=variables.filter((_,i)=>lookup(projection,2*i).result===1)
    frames.push(step('投影掉对象列',
      `对 h 取存在量化，把 h 的低、高分支取逻辑或。${kept.length} 个变量至少有一个候选对象，投影后还需 ${decisionCount(projection)} 个内部结点。`,
      picture(projection,projection,-1,`∃h pts(v,h) · 保留 ${set(kept)}`)))
    return frames
  }
}
