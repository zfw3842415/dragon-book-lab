import {ensure,input,range,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {arc,difference,graph,intersect,point,sameSet,set,union,uniq} from './common'

const policies=['合并上下文','保留末项','保留两项','省略递归边']
const labels=['a','b','c'],outputs=['p','q','t']
const format=(value:string)=>value?'('+[...value].join(',')+')':'ε'
type State={fn:'walk'|'id';context:string;edges:number[]}
type Transfer={from:number;to:number;returning:boolean;objects:string[]}
type RecordState={params:string[][];returns:string[][];changes:number[][];transfers:Transfer[]}

function extend(prefix:string,label:string,policy:string) {
  if(policy==='省略递归边')return label==='r'?prefix:prefix+label
  const k=policies.indexOf(policy)
  return k===0?'':(prefix+label).slice(-k)
}

/** Contexts are finite: either k-bounded or taken along the DAG of SCCs. */
export function contextFlow(objects:string[],recursive:boolean,policy:string) {
  const states:State[]=[]
  function intern(fn:State['fn'],context:string) {
    const old=states.findIndex(s=>s.fn===fn&&s.context===context)
    return old<0?states.push({fn,context,edges:[]})-1:old
  }
  const entries=objects.map((_,i)=>intern('walk',extend('',labels[i],policy)))
  for(let i=0;i<states.length;i++){
    const s=states[i]
    if(s.fn==='id')continue
    if(recursive)s.edges.push(intern('walk',extend(s.context,'r',policy)))
    s.edges.push(intern('id',extend(s.context,'s',policy)))
  }
  let params=states.map<string[]>(()=>[]),returns=states.map<string[]>(()=>[])
  entries.forEach((entry,i)=>{params[entry]=union(params[entry],[objects[i]])})
  const snapshots:RecordState[]=[{params,returns,changes:uniq(entries).map(i=>[i,2]),transfers:[]}]
  for(;;){
    const nextParams=[...params],nextReturns=[...returns]
    const transfers:Transfer[]=[]
    const send=(from:number,to:number,returning:boolean,values:string[])=>{
      const objects=difference(values,(returning?returns:params)[to])
      if(objects.length)transfers.push({from,to,returning,objects})
    }
    states.forEach((s,i)=>{
      if(s.fn==='id'){
        send(i,i,true,params[i])
        nextReturns[i]=params[i]
      }
      for(const target of s.edges){
        send(i,target,false,params[i])
        send(target,i,true,returns[target])
        nextParams[target]=union(nextParams[target],params[i])
        // Return only through edges targeting this particular callee context.
        nextReturns[i]=union(nextReturns[i],returns[target])
      }
    })
    const changes=states.flatMap((_,i)=>[
      ...(sameSet(params[i],nextParams[i])?[]:[[i,2]]),
      ...(sameSet(returns[i],nextReturns[i])?[]:[[i,3]])])
    if(!changes.length)break
    params=nextParams;returns=nextReturns
    snapshots.push({params,returns,changes,transfers})
  }
  return {states,entries,snapshots,results:entries.map(i=>returns[i])}
}

export const context:Demo={
  title:'递归之后，指针还能回到原来的入口吗？',
  controls:[select('上下文策略',policies,'mode','保留两项'),
    select('walk 的路径',['可能递归','只调用 id'],'recursion'),
    input('各调用点传入的对象','A B','依次为 a、b 或 a、b、c 填入分配点。用 2 至 3 个大写字母，空格隔开，允许重复。')],
  presets:[{label:'短调用串',params:{mode:'保留末项',recursion:'只调用 id'}},
    {label:'递归合并',params:{mode:'保留两项',recursion:'可能递归'}},
    {label:'相同分配点',params:{mode:'省略递归边',source:'A A B'}}],
  how:'walk(v) 可在 r 以相同实参递归，也可在 s 调用 id(v)，两条路径都直接返回调用结果。id 原样返回参数。堆对象只按分配点命名。省略递归边模式仅从调用串中去掉 r，仍传播递归调用的事实。',
  build:({source,recursion,mode})=>{
    const objects=source.split(/[\s,，]+/)
    ensure(objects.length>=2&&objects.length<=3&&objects.every(s=>/^[A-Z]$/.test(s)),
      '请输入 2 至 3 个大写单字母表示分配点，用空格隔开。')
    const recursive=recursion==='可能递归'
    const {states,snapshots,results}=contextFlow(objects,recursive,mode)
    const path=(prefix:string)=>[...prefix].reduce((history,c)=>extend(history,c,mode),'')
    const contexts=objects.map((_,i)=>[labels[i],labels[i]+'s',...(recursive?[labels[i]+'rs']:[])])
    const merged=intersect(results[0],results[1])
    const frames:Frame[]=[
      step('同一个参数沿两种边传递',
        recursive?'r 从 walk 回到 walk，s 通向 id。无论递归多少次，只要正常返回，具体执行都会交回最初传入的对象。':
        '所有入口先进入 walk，再经过同一个 s 调用 id。id 和 walk 都直接交回参数，没有其他赋值。',
        graph([...objects.map((h,i)=>point(labels[i],14,objects.length===2?23+49*i:15+32*i,labels[i],
          `${outputs[i]} = walk(${h})`)),
          {...point('walk',50,58,'walk','参数 v'),active:true},point('id',85,58,'id','返回 v')],
        [...objects.map((_,i)=>arc(labels[i],'walk')),arc('walk','id','s'),...(recursive?[arc('walk','walk','r')]:[])],
        mode+' · 调用点用小写字母表示','同一大写字母始终表示同一抽象堆对象')),
      step('给过程实例命名',mode==='省略递归边'?
        '沿非递归调用保留历史。省去递归分量内部的 r 后，同一入口的不同深度会复用同一个 walk 实例。':
        mode==='合并上下文'?'所有调用串都映射到空串 ε。同一个过程的各个入口会合并到一行。':
        '只保留最近的调用点，越早的区别越容易被截掉。表中展示到达 id 的短路径，求解器还会继续处理更深的递归。',
        table(['入口','walk 环境','经 s 到 id',...(recursive?['经 r、s 到 id']:[])],
          contexts.map(xs=>[xs[0],...xs.map(xs=>format(path(xs)))]),undefined,
          mode+' · ε 表示空串',`闭包展开后共 ${states.length} 个过程实例`))
    ]
    snapshots.forEach(({params,returns,changes},i)=>{
      const inCount=changes.filter(([,col])=>col===2).length,outCount=changes.length-inCount
      const why=i===0?'把各入口的对象加入对应 walk 实例。同一上下文收到的多个实参取并集。':
        inCount&&outCount?'本轮既有实参进入更深的环境，也有结果沿匹配的调用边返回。':
        inCount?'沿调用边向下传递实参。多个入口若进入同一行，就不再分别追踪各自的对象。':
        'id 返回自己的形参。walk 只接收本行所调用实例的返回集合，再把不同分支的结果取并。'
      frames.push(step(i?`传播第 ${i} 轮 · 更新 ${changes.length} 格`:'建立入口事实',why,
        table(['过程','上下文','形参指向','返回指向'],states.map((s,j)=>[s.fn,format(s.context),set(params[j]),set(returns[j])]),
          undefined,'每行代表一个过程和一个上下文','高亮本轮扩大的指向集合',changes)))
    })
    frames.push(step('沿入口边取回结果',`pts(p) ∩ pts(q) = ${set(merged)}。`+
      (merged.length?objects[0]===objects[1]?'前两个实参来自同一分配点。细分调用串仍无法拆开这个堆对象。':
        '两个不同分配点出现在共同候选中。这里的合并让分析多报了可能别名。':'两个入口的返回集合互不相交，可以排除这两个结果之间的别名。'),
      trace([row('传入对象',objects),row('接收变量',outputs.slice(0,objects.length)),
        row('返回候选',results.map(set),range(results.length),'teal')],mode+' · 指向关系已稳定','各列按调用点顺序一一对应')))
    frames.push(step('把精度与分析规模放在一起看',
      recursive?'固定长度的调用串可能被足够多的 r 填满。跳过递归分量内部的调用点，可在本例保留入口区别，同时限制状态总数。':
      '共同的 s 会让长度为 1 的调用串合并。保留两项即可把不同入口区分到 id 内部。',
      table(['策略','实例数',...outputs.slice(0,objects.length)],policies.map(p=>{
        const result=contextFlow(objects,recursive,p)
        return [p,String(result.states.length),...result.results.map(set)]
      }),policies.indexOf(mode),'对照不同策略的最终指向集合','只统计 walk 和 id 的逻辑实例')))
    return frames
  }
}
