import {ensure,input,range,row,select,step,trace,type Demo,type Frame,table} from '../model'
import {arc,difference,graph,point,set,union,uniq} from './common'

const classes=['A','B','C']
const dispatchModes=['各自实现','B 继承','B、C 继承']
const runTarget=(type:string,mode:string)=>
  (mode==='B、C 继承'||mode==='B 继承'&&type==='B'?'A':type)+'.run'
const heap=(types:string[])=>set(types.map(t=>'h'+t))
const site=(name:string)=>name.endsWith('run')?'c₂':'c₃'

/** One abstract allocation per class. A receiver is propagated even when its method edge is old. */
export function resolveDispatch(source:string,links:string,mode:string) {
  const seed=uniq(source.trim().split(/[\s,，]+/)).sort()
  const returns=links.trim().split(/[\s,，]+/)
  ensure(seed.length>=1&&seed.every(c=>classes.includes(c)),'make 的返回类型请从 A、B、C 中选，用空格隔开。')
  ensure(returns.length===3&&returns.every(c=>c==='-'||classes.includes(c)),
    '请依次填写 A、B、C 的 next 返回类型，用空格隔开。无后继写 -。')
  const methods=[...uniq(classes.map(t=>runTarget(t,mode))),...classes.map(t=>t+'.next')]
  const receivers=new Map(methods.map(m=>[m,[] as string[]]))
  const rounds:{
    delta:string[];known:string[];added:string[];fresh:string[];updated:string[]
    receivers:Map<string,string[]>;results:string[]
  }[]=[]
  let known=seed,delta=seed
  while(delta.length){
    const fresh:string[]=[],updated:string[]=[]
    for(const type of delta)for(const name of [runTarget(type,mode),type+'.next']){
      const before=receivers.get(name)!
      if(!before.length)fresh.push(name)
      receivers.set(name,union(before,[type]))
      updated.push(name)
    }
    const results=delta.map(t=>returns[classes.indexOf(t)])
    const added=difference(uniq(results.filter(t=>t!=='-')),known)
    rounds.push({delta,known,added,fresh,updated:uniq(updated),receivers:new Map(receivers),results})
    known=union(known,added)
    delta=added
  }
  const targets=methods.filter(m=>receivers.get(m)!.length)
  const routes=classes.map((type,i)=>({type,run:runTarget(type,mode),next:type+'.next',returns:returns[i]}))
  return {seed,returns,methods,rounds,known,receivers,targets,routes}
}

export const dispatch:Demo={
  title:'让接收对象和调用图一起增长',
  controls:[select('run 的实现',dispatchModes,'mode','B 继承'),
    input('make 可能返回的类型','A','从 A、B、C 中选择一个或多个类型，用空格隔开。'),
    input('三种 next 的返回值','B C -','按 A、B、C 的次序填写 next 的返回类型。空引用写 -。','links')],
  presets:[{label:'沿链发现',params:{source:'A',links:'B C -'}},{label:'遇到环',params:{source:'A',links:'B A -'}},
    {label:'两个入口',params:{source:'A C',links:'B - A',mode:'B、C 继承'}}],
  how:'先调用 x = f.make()，再循环执行 x.run() 和 x = x.next()，x 为空时退出。只考虑已知类 A、B、C，每类一个分配点。B、C 可继承 A.run，各自实现 next。run 不改写引用。',
  build:({source,links,mode})=>{
    const {seed,returns,methods,rounds,known,targets,receivers}=resolveDispatch(source,links,mode)
    const frames:Frame[]=[
      step('第一条边从工厂开始',
        `已知 f 的动态类型为 F，c₁ 只能进入 F.make。把返回的 ${heap(seed)} 加入 pts(x)，它们将解开后续的虚调用。`,
        graph([point('f',9,47,'f','hF'),point('c1',29,47,'c₁','x = f.make()'),
          {...point('make',52,47,'F.make','this = hF'),active:true},point('x',73,47,'x',heap(seed)),
          point('run',91,21,'c₂','x.run()'),point('next',91,73,'c₃','x.next()')],
        [arc('f','c1'),{...arc('c1','make'),active:true},{...arc('make','x','返回'),active:true,dashed:true},
          arc('x','run'),arc('x','next')],'循环中的两个调用都用 x 作接收者','实线传入接收者，虚线带回返回对象')),
      step('建立按类型分派的规则',
        '按接收对象的实际类型查找方法实现。若两个类型共用同一方法体，上下文无关分析会把它们都传入该方法的 this。',
        table(['类型','c₂ 目标','c₃ 目标','next 返回'],classes.map((t,i)=>
          [t,runTarget(t,mode),t+'.next',returns[i]==='-'?'空引用':'h'+returns[i]]),
          undefined,'已知实现与返回摘要','候选由 pts(x) 决定，尚未发现的类型暂不连边',seed.map(t=>[classes.indexOf(t),0])))
    ]
    rounds.forEach(({delta,known,added,fresh,updated,receivers,results},i)=>{
      const nodes=[point('c₂',10,47,'c₂','x.run()'),point('c₃',90,47,'c₃','x.next()'),
        ...methods.map(m=>{
          const run=site(m)==='c₂',types=receivers.get(m)!
          const column=methods.filter(name=>site(name)===site(m))
          const y=column.length===1?47:15+64*column.indexOf(m)/(column.length-1)
          return {...point(m,run?35:65,y,m,'this '+heap(types)),active:updated.includes(m),done:!!types.length}
        })]
      const edges=methods.filter(m=>receivers.get(m)!.length).map(m=>({
        ...arc(site(m),m),active:fresh.includes(m)
      }))
      frames.push(step(`第 ${i+1} 轮 · 解析虚调用`,
        `新接收者 ${heap(delta)} 带来 ${fresh.length} 条新调用边。`+
        (fresh.length<2*delta.length?'已有目标也要更新 this，同一实现可以接收不同类型的对象。':'把接收者交给每个实际实现的 this。'),
        graph(nodes,edges,`${mode} · pts(x) = ${heap(known)}`,'高亮新边和本轮收到对象的方法')))
      frames.push(step(`第 ${i+1} 轮 · 沿返回边传播`,added.length?
        `c₃ 把 ${heap(added)} 首次带入 x。此前的候选继续保留，新对象可能暴露更多调用目标。`:
        '返回的非空对象都已在 pts(x) 中。每个已知对象的调用都已处理，再走一轮也不会增加事实。',
        trace([row('本轮方法',delta.map(t=>t+'.next'),range(delta.length)),
          row('对应返回',results.map(t=>t==='-'?'空引用':'h'+t),range(results.length),'violet'),
          row('新增对象',added.map(t=>'h'+t),range(added.length),'teal'),row('合并后',heap(union(known,added)))],
          'x = x.next() · 空引用不产生下一次调用','每个新接收者只需分派一次')))
    })
    frames.push(step('调用图和指向关系同时稳定',
      `从 c₁ 开始共发现 ${1+targets.length} 条调用边，x 的候选为 ${heap(known)}。若还允许加载未知实现，需要扩充模型才能沿用结论。`,
      table(['调用点','实际实现','this 的候选'],[['c₁','F.make','{hF}'],
        ...targets.map(m=>[site(m),m,heap(receivers.get(m)!)])],undefined,
        '只列出已发现的目标','同一实现收到的对象取并集')))
    return frames
  }
}
