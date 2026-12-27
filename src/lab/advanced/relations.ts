import {ensure,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {program,uniq} from './common'

const base='path(X,Y) :- edge(X,Y)'
const rule='path(X,Z) :- path(X,Y), edge(Y,Z)'
const reflexive='path(X,X) :- node(X)'
const pair=(k:string)=>`(${k[0]},${k[1]})`

export function parseEdges(source:string) {
  const entries=source.trim().split(/[\r\n;；.]+/).map(x=>x.trim()).filter(Boolean)
  ensure(entries.length>=1&&entries.length<=16,'请输入 1 至 16 条 edge 事实，每行一条。')
  const edges=uniq(entries.map((line,i)=>{
    const found=/^edge\s*\(\s*([a-z])\s*[,，]\s*([a-z])\s*\)$/.exec(line)
      ?? /^([a-z])\s*(?:->|→)\s*([a-z])$/.exec(line)
    ensure(found,`第 ${i+1} 条事实有误。请写 edge(a,b) 或 a→b，结点用单个小写字母。`)
    return found[1]+found[2]
  }))
  ensure(uniq(edges.flatMap(e=>[...e])).length<=8,'图中最多容纳 8 个不同的结点。')
  return edges
}

/** A round only consumes tuples known before the start of that round. */
export function pathClosure(input:string[],semi:boolean,zero:boolean) {
  const edges=uniq(input)
  const nodes=uniq(edges.flatMap(e=>[...e])).sort()
  const born=new Map<string,number>()
  // Keep a single witness for each fact, including the empty path on a node.
  const witnesses=new Map(edges.map(e=>[e,e]))
  if(zero)nodes.forEach(x=>witnesses.set(x+x,x))
  let delta=uniq([...edges,...(zero?nodes.map(x=>x+x):[])])
  const rounds:{added:string[];matches:number;basis:number;proof?:string}[]=[
    {added:delta,matches:0,basis:0}
  ]
  delta.forEach(k=>born.set(k,1))
  let joins=0
  while(delta.length) {
    const basis=semi?delta:[...born.keys()]
    const additions=new Set<string>()
    let matches=0,proof:string|undefined
    for(const xy of basis)for(const yz of edges) {
      if(xy[1]!==yz[0])continue
      matches++
      const xz=xy[0]+yz[1]
      if(born.has(xz)||additions.has(xz)) continue
      additions.add(xz)
      witnesses.set(xz,witnesses.get(xy)!+yz[1])
      proof??=xy+yz[1]
    }
    joins+=matches
    delta=[...additions]
    rounds.push({added:delta,matches,basis:basis.length,proof})
    delta.forEach(k=>born.set(k,rounds.length))
  }
  return {nodes,edges,born,rounds,joins,witnesses}
}

export const relations:Demo={
  title:'让 Datalog 沿边推出整张可达表',
  controls:[select('求值方式',['半朴素','朴素']),select('允许的路径',['至少一条边','允许零步'],'length'),
    program('输入关系 edge','edge(a,b).\nedge(b,c).\nedge(c,d).',
      '每行写 edge(a,b). 或 a→b。最多 16 条事实、8 个结点，结点用单个小写字母。',320)],
  presets:[{label:'直链',params:{source:'a→b\nb→c\nc→d'}},
    {label:'分叉后汇合',params:{source:'a→b\na→c\nb→d\nc→d\nd→e'}},
    {label:'有向环',params:{source:'a→b\nb→c\nc→a\nc→d'}}],
  how:'规则固定，编辑外延事实 edge。每轮只读轮初的 path，按两个原子的共同变量 Y 连接。朴素法扫描全部已知路径，半朴素法只用上轮增量 Δ。',
  build:({mode,source,length})=>{
    const semi=mode==='半朴素',zero=length==='允许零步'
    const {nodes,edges,born,rounds,joins}=pathClosure(parseEdges(source),semi,zero)
    const makeTable=(round:number,footer:string)=>{
      const positions:number[][]=[]
      const rows=nodes.map((from,i)=>[from,...nodes.map((to,j)=>{
        const first=born.get(from+to)
        if(!round)return edges.includes(from+to)?'✓':'·'
        if(first===round)positions.push([i,j+1])
        return first&&first<=round?String(first):'·'
      })])
      return table(['起点 \\ 终点',...nodes],rows,undefined,
        round?'path · 数字表示首次推出的轮次':'edge · 行指向列',footer,positions)
    }
    const frames:Frame[]=[
      step('从输入事实开始',`去重后得到 ${edges.length} 条边，涉及 ${nodes.length} 个结点。edge 是直接给出的外延关系，path 要靠规则推导。`,
        makeTable(0,'结点集合取所有边的端点')),
      step('确定非递归规则',zero?
        '每条边给出一条路径，每个结点还有一条到自身的零步路径。自环与零步路径只记录一个有序对。':
        '一条边就是长度为 1 的路径。目前不补零步路径，只有存在回路时才可能推出自身可达。',
        trace([row('初始规则',base,[0]),...(zero?[row('零步规则',reflexive,[0])]:[]),
          row('递归规则',rule,[],'violet')],'同名变量必须取同一个值','node 由 edge 的两个端点列取并集得到'))
    ]
    let total=0
    rounds.forEach(({added,basis,matches,proof},i)=>{
      if(proof){
        const [x,y,z]=proof
        frames.push(step(`第 ${i+1} 轮 · 配对示例`,
          `取 X = ${x}、Y = ${y}、Z = ${z}。前一条路径的终点与新边的起点相同，可以把路径再延长一步。`,
          trace([row(semi?'来自 Δ':'已知路径','path'+pair(x+y),[0]),
            row('已有边','edge'+pair(y+z),[0],'violet'),row('新路径','path'+pair(x+z),[0],'teal')],
          rule,'只展示本轮的一次成功推导')))
      }
      total+=added.length
      const note=i===0?'把初始规则推出的有序对去重，作为第一批增量。':
        `用 ${basis} 条${semi?'新增':'已知'}路径与 edge 连接，得到 ${matches} 次匹配。`+
        (added.length?`删去重复和已知的结论，留下 ${added.length} 条新路径。`:'没有新有序对可加入，已经达到最小不动点。')
      frames.push(step(`第 ${i+1} 轮 · ${added.length?'新增 '+added.length+' 条':'Δ 为空'}`,note,
        makeTable(i+1,`${mode} · 本轮新增 ${added.length} 条 · 已知 ${total} / ${nodes.length**2} 个有序对`)))
    })
    const other=pathClosure(edges,!semi,zero)
    const naive=semi?other.joins:joins, incremental=semi?joins:other.joins
    frames.push(step('比较两种求值的工作量',
      `两种方法都得到 ${born.size} 个有序对。半朴素法少做 ${naive-incremental} 次满足连接条件的匹配，节省的部分只会推出已知结论。`,
      table(['算法','递归匹配数','非空轮数','结果大小'],['半朴素','朴素'].map((m,i)=>
        [m,String(i?naive:incremental),String(rounds.length-1),String(born.size)]),
        semi?0:1,'计入最后一轮空增量的匹配','匹配数只统计满足 Y 相等的组合，不代表运行时间')))
    return frames
  }
}
