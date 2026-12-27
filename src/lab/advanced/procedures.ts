import {ensure,input,parseInts,range,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {arc,graph,intersect,point,signed} from './common'

const approaches=['合并调用','末尾一项','末尾两项','过程摘要']
type Constant=number|null
const describe=(x:Constant)=>x===null?'NAC':String(x)

/** Two calls in main pass through one common call site inside wrap. */
export function callAnalysis(left:number,right:number,a:number,b:number,mode:string) {
  const depth=approaches.indexOf(mode),summary=depth===3
  const merge:Constant=left===right?left:null
  const apply=(x:Constant):Constant=>a===0?b:x===null?null:a*x+b
  const args=[left,right]
  const wrap=depth===0?[merge,merge]:args
  const leaf=depth<2?[merge,merge]:args
  const returns=leaf.map(apply)
  const difference=returns[0]===null||returns[1]===null?null:returns[1]-returns[0]
  return {args,wrap,leaf,returns,difference,summary,depth}
}

const calls:Demo={
  title:'实参会沿哪条返回边回来？',
  controls:[select('分析方式',approaches,'mode','末尾一项'),
    input('两处实参','3 7','依次填入 c₁、c₂ 的实参，绝对值不超过 99。'),
    input('函数系数','2 0','f(x) = a × x + b。依次填入 a、b，绝对值不超过 9。','coeff')],
  presets:[{label:'共同中转点',params:{mode:'末尾一项'}},{label:'分开调用链',params:{mode:'末尾两项'}},
    {label:'常量函数',params:{mode:'合并调用',coeff:'0 5'}}],
  how:'main 在 c₁、c₂ 得到 u、v。wrap 在 c₃ 调用 f 并原样返回。比较不同长度的调用串和仿射摘要，NAC 表示不能确定唯一常量。',
  build:({source,coeff,mode})=>{
    const [left,right]=parseInts(source,2,2,99),[a,b]=parseInts(coeff,2,2,9)
    const {args,wrap,leaf,returns,difference,depth,summary}=callAnalysis(left,right,a,b,mode)
    const formula=`${a}x ${signed(b)}`
    const callSites=['c₁','c₂']
    const splitW=!summary&&depth>=1,splitF=!summary&&depth>=2
    const ids=(split:boolean)=>split?[0,1]:[0]
    const y=(i:number,split=true)=>split?[21,73][i]:47
    const phase=(k:number)=>{
      const backwards=k>2
      const nodes=[
        {...point('main',8,47,'main'),jump:0},
        ...args.map((arg,i)=>({...point('c'+i,25,y(i),callSites[i],
          k<4?'实参 '+arg:['u','v'][i]+' = '+describe(returns[i])),jump:k<4?1:4})),
        ...ids(splitW).map(i=>({...point('w'+i,45,y(i,splitW),'wrap',summary?(k<3?'参数 x':formula):
          k===0?undefined:k<4?'x = '+describe(wrap[i]):'返回 '+describe(returns[i])),jump:1})),
        ...ids(splitW).map(i=>({...point('s'+i,65,y(i,splitW),'c₃',splitW?callSites[i]+' · c₃':undefined),jump:2})),
        ...ids(splitF).map(i=>({...point('f'+i,87,y(i,splitF),'f',summary||k<2?formula:
          k===2?'x = '+describe(leaf[i]):'返回 '+describe(returns[i])),jump:3}))
      ]
      const links=[
        ...args.map((_,i)=>arc('main','c'+i)),
        ...args.map((_,i)=>arc('c'+i,'w'+(splitW?i:0))),
        ...ids(splitW).map(i=>arc('w'+i,'s'+i)),
        ...ids(splitW).map(i=>arc('s'+i,'f'+(splitF?i:0)))
      ]
      const active=['mainc','cw','wsf','fsw','wc'][k]
      return graph(nodes.map(n=>({...n,active:active.includes(n.id[0])})),links.map(e=>({
        ...(backwards?arc(e.to,e.from):e),dashed:backwards,
        active:active.includes(e.from[0])&&active.includes(e.to[0])
      })),mode+' · '+(backwards?'沿匹配的返回边传值':'沿调用边传入实参'),
      summary?'用 x 表示尚未代入的实参':`wrap 的分析副本 ${ids(splitW).length} 个 · f 的分析副本 ${ids(splitF).length} 个`)
    }
    const actual=a*(right-left)
    return [
      step('同一个过程有两处来电',`c₁ 执行 u = wrap(${left})，c₂ 执行 v = wrap(${right})。沿两条调用路径追踪实参，最后再求 v − u。`,phase(0)),
      step(summary?'把输入留作符号':'检查 wrap 的入口',summary?
        '先用形参 x 表示任意一次调用。分析 wrap 的返回值时，要先知道它调用的 f 做了什么。':
        splitW?'目前的调用串分别为 (c₁) 和 (c₂)。给 wrap 建两个逻辑副本，实参分别进入各自的局部环境。':
        `两处调用合用一个入口。把 ${left} 与 ${right} 交汇，形参 x 得到 ${describe(wrap[0])}。`,phase(1)),
      step('两条路都经过 c₃',summary?'f 没有可见的副作用，只需把输出写成输入的函数。':
        splitF?'调用串 (c₁,c₃) 与 (c₂,c₃) 仍然不同，f 的两份入口事实不会混合。':
        (splitW?'只记最后一个调用点，两个调用串都缩为 (c₃)。':'没有保留调用历史。')+
          `f 的入口合并后得到 x = ${describe(leaf[0])}。`,phase(2)),
      step(summary?'由下而上合成摘要':'计算 f 的返回值',summary?
        `f 的摘要是 x ↦ ${formula}。wrap 原样返回 f(x)，因此可复用同一映射。`:
        a===0?`线性项系数为 0，化简后恒为 ${b}，即使输入未知也能确定结果。`:
        leaf[0]===null?'一次合并丢失了实参的区别。非零系数的仿射运算无法恢复各自的常量。':
        `按 f(x) = ${formula} 分别求值，沿原调用路径向上返回。`,phase(3)),
      step('把结果交回调用者',`${summary?'分别将两个实参代入摘要。':''}u = ${describe(returns[0])}，v = ${describe(returns[1])}。`+
        (difference===null?'逐变量常量传播无法断定差值。':`因此 v − u = ${difference}。`),phase(4)),
      step('比较四种分析',`顺序执行的差值为 ${actual}。若实参不同且 f 确实依赖输入，调用串至少保留两项才能区分这两条路径。`,
        table(['分析方式','u','v','v − u'],approaches.map(s=>{
          const r=callAnalysis(left,right,a,b,s)
          return [s,...r.returns.map(describe),describe(r.difference)]
        }),depth,'常量传播结果','摘要按输入分别求值，无需复制过程体'))
    ]
  }
}

const policies=['分离数组','原地更新','共享计数器']
type Footprint={reads:string[];writes:string[]}
function footprint(spec:string,mode:string,name:string):Footprint {
  const [read,write,length]=parseInts(spec,3,3,11)
  ensure(read>=0&&write>=0&&length>=1&&length<=8&&Math.max(read,write)+length<=12,
    `${name} 的长度须为 1 至 8，并且两个区间的下标都要落在 0 至 11。`)
  const region=(array:string,start:number)=>range(length).map(i=>`${array}[${start+i}]`)
  const extra=mode==='共享计数器'?['total']:[]
  return {reads:[...region('A',read),...extra],writes:[...region(mode==='原地更新'?'A':'B',write),...extra]}
}

export function compareEffects(left:string,right:string,mode:string) {
  const p=footprint(left,mode,'P'),q=footprint(right,mode,'Q')
  const pairs:[string,string[],string[],string,string][]=[
    ['真依赖',p.writes,q.reads,'P 写','Q 读'],
    ['反依赖',p.reads,q.writes,'P 读','Q 写'],
    ['输出依赖',p.writes,q.writes,'P 写','Q 写']
  ]
  const checks=pairs.map(([kind,x,y,first,second])=>({kind,first,second,x,y,overlap:intersect(x,y)}))
  return {p,q,checks,conflict:checks.some(c=>c.overlap.length>0)}
}

const effects:Demo={
  title:'把辅助函数的读写也算进来',
  controls:[select('存储方式',policies,'mode','共享计数器'),
    input('过程 P','0 0 4','依次填读起点、写起点和长度。长度 1 至 8，下标 0 至 11。','left'),
    input('过程 Q','4 4 4','与 P 使用相同格式。原执行次序是先 P 后 Q。','right')],
  presets:[{label:'隐藏写入',params:{mode:'共享计数器'}},
    {label:'只读区重合',params:{mode:'分离数组',right:'0 4 4'}},
    {label:'先写再读',params:{mode:'原地更新',left:'0 4 4',right:'4 8 4'}}],
  how:'P、Q 从 A 读取连续一段数据，写到独立数组 B 或原数组 A。共享计数器模式还会调用 tick 更新 total。假定除此以外没有别名、异常、同步或其他副作用。',
  build:({left,right,mode})=>{
    const {p,q,checks,conflict}=compareEffects(left,right,mode)
    const tick=mode==='共享计数器'
    const summary=(include:boolean)=>{
      const record=(name:string,locations:string[])=>{
        const values=locations.filter(x=>include||x!=='total')
        return row(name,values,values.includes('total')?[values.indexOf('total')]:[],'amber')
      }
      return trace([record('P 读',p.reads),record('P 写',p.writes),record('Q 读',q.reads),record('Q 写',q.writes)],
        include?'完整的过程摘要':'从局部数组访问开始',include&&tick?'tick 先读 total，再写 total + 1':'只读同一位置不会形成写冲突')
    }
    const frames:Frame[]=[
      step('把形参区间换成实际地址','将两个过程的起点和长度代入读写摘要。即使下标相同，也要先分清属于哪个数组。',summary(false)),
      step('向下追踪被调用的过程',tick?
        '两个过程都调用 tick。total 的旧值参与加法，新值又写回原处，所以调用者的读集和写集都要包含 total。':
        '本例没有额外的全局读写。接下来按先 P 后 Q 的原次序，分别排查三类冲突。',summary(true))
    ]
    for(const {kind,first,second,x,y,overlap} of checks) {
      const show=(name:string,items:string[])=>row(name,items,range(items.length).filter(i=>overlap.includes(items[i])),'amber')
      const why=kind==='真依赖'?'Q 可能读不到 P 写入的新值。':kind==='反依赖'?
        'Q 若提前写入，P 就可能读不到原来的值。':'交换两次写入可能改变最终保留的内容。'
      frames.push(step('检查'+kind,`${first} 与 ${second} 的位置有 ${overlap.length} 处重合。`+
        (overlap.length?why:'这一类访问没有形成跨过程约束。'),
        trace([show(first,x),show(second,y),row('交集',overlap,range(overlap.length),overlap.length?'rose':'teal')],
          mode+' · P 在前，Q 在后','高亮同时出现在两组访问中的位置')))
    }
    const shared=intersect(p.reads,q.reads)
    frames.push(step(conflict?'需要先处理读写冲突':'这两次调用可以独立执行',
      conflict?(tick?'可先尝试把统计量改成局部计数，再按规定合并。数组区间仍需另行检查。':'仅凭返回值互相独立，无法保证交换这些内存操作后结果不变。'):
      `两者共同读取 ${shared.length} 个位置，涉及写入的三个交集都为空。在给定假设下可并行。`,
      table(['存储方式','真依赖','反依赖','输出依赖','直接并行'],policies.map(m=>{
        const r=compareEffects(left,right,m)
        return [m,...r.checks.map(c=>String(c.overlap.length)),r.conflict?'需处理':'可以']
      }),policies.indexOf(mode),'同一组区间下各类冲突的位置数','同一个位置可能出现在多类冲突中')))
    return frames
  }
}
export const procedures={calls,effects}
