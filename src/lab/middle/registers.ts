import { ensure, fmt, input, range, row, select, step, table, trace, type Demo, type Figure, type Frame, type Node, type Tone } from '../model'
import { blockSource, isVar, liveNames, nextUses, parseBlock, type Uses } from './blocks'
import { cells, mnemonic, sample, unique } from './shared'

const reg=(i:number)=>'R'+i
const operand=(a:string)=>isVar(a)?a:'#'+a

// Capture the reads separately from the post-instruction state. In particular the
// two sources of an in-place SUB must still come from the *previous* snapshot.
export type ProcessorState={
  registers:string[][]
  memory:{name:string;value?:string;stale?:boolean}[]
  op:string
  reads:string[]
  write?:string
  emitted?:string
  stack?:boolean
  cost?:number
  choice?:RegisterChoice
}
export type RegisterChoice={
  selected:number
  options:{blocked:boolean;rank:number;stores:string[];active:string[];next:number|null}[]
}
export const withProcessor=(fig:Figure,processor:ProcessorState)=>({...fig,processor})
export type AllocationState={
  count:number
  stack:string[]
  candidates:string[]
  assignment:Record<string,number>
  spills:string[]
}

const generator:Demo={
  title:'跟着描述符给基本块生成代码',
  intro:'寄存器里可以同时登记几个名字。每次准备覆盖寄存器，先查哪些值还要用，内存有没有它们的最新副本。',
  controls:[
    select('通用寄存器数',['2','3','4'],'regs'),
    blockSource('t = a+b\nx = t\nu = c-d\nz = x*u'),liveNames('z'),
  ],
  presets:[
    sample('复制共享位置','t=a+b\nx=t',{live:'t x'}),
    sample('保留旧值','x=a+b\ny=x\nx=x+1\nz=y-x',{live:'z'}),
    sample('两只寄存器不够','p=a+b\nq=c+d\nr=p*q',{live:'r'}),
    sample('原地更新','i=i+1\ns=s+i',{live:'i s'}),
  ],
  how:'指令先读源再写目标。寄存器行列出它保存的名字，位置行反查当前副本，M 表示各自的内存槽。出口只交付指定名字。常量可重新装入。',
  build({source,live,regs}){
    const {program,outputs,all}=parseBlock(source,live)
    const uses=nextUses(program,outputs), ids=range(+regs)
    const desc=ids.map(()=>new Set<string>()), memory=new Set(all)
    const owner=(x:string)=>desc.findIndex(set=>set.has(x))
    const lines:string[]=[],frames:Frame[]=[]
    let spill=0, index=0, choice:RegisterChoice|undefined
    function draw(hot:number,focus:string[],footer:string,op:string,reads:string[],write?:string) {
      const locations=unique(focus.filter(isVar)).map(x=>{
        const p=owner(x)
        const where=[...(memory.has(x)?['M']:[]),...(p>=0?[reg(p)]:[])]
        return x+'→'+(where.join('/')||'已死')
      })
      return withProcessor(trace([
        row('寄存器',desc.map((set,i)=>reg(i)+'='+fmt([...set].map(operand))),hot>=0?[hot]:[]),
        row('位置',cells(locations),[],'teal'),
        row('最近指令',lines.at(-1)??'尚未发出',lines.length?[0]:[],'violet'),
      ],index<program.length?'第 '+(index+1)+' 行    '+program[index].text:'块出口    需要 '+fmt(outputs),footer),{
        registers:desc.map(set=>[...set].map(operand)),memory:all.map(name=>({name,stale:!memory.has(name)})),
        op,reads,write,emitted:write&&op!=='alias'?lines.at(-1):undefined,
        choice:op==='spill'||op==='LD'||op==='ADD'||op==='SUB'||op==='MUL'?choice:undefined,
      })
    }
    function save(i:number,x:string,atExit=false){
      const line='ST '+x+', '+reg(i)
      lines.push(line)
      memory.add(x)
      if(!atExit)spill++
      frames.push(step(line,atExit?'出口还要读取 '+x+'。把它的最新值交付到内存。':x+' 之后仍要使用，最新副本只在 '+reg(i)+'。覆盖之前先保存到内存。',draw(i,[x,...desc[i]],'写回后 '+x+' 在 M 和 '+reg(i)+' 中都有效',atExit?'exit':'spill',[reg(i)],x)))
    }
    // All sources are read before the destination changes. The definition kills dst
    // only at the arithmetic instruction, never during the earlier source loads.
    function choose(need:Uses,blocked:Set<number>,dst?:string,prefer?:number){
      const options=ids.map(i=>{
        const active=[...desc[i]].filter(x=>x!==dst&&need.has(x))
        const stores=active.filter(x=>!memory.has(x))
        const rank=i===prefer&&!active.length?0:!desc[i].size?1:!active.length?2:3
        const future=Math.min(999,...active.map(x=>need.get(x)||998))
        return {i,stores,active,rank,future,blocked:blocked.has(i)}
      })
      const candidates=options.filter(o=>!o.blocked)
      candidates.sort((a,b)=>a.stores.length-b.stores.length||a.rank-b.rank||b.future-a.future||a.i-b.i)
      const {i,stores}=candidates[0]
      // Keep the comparison as it was *before* any compulsory stores.
      choice={selected:i,options:options.map(({blocked,rank,stores,active,future})=>({
        blocked,rank,stores,active,next:future===999?null:future===998?0:future,
      }))}
      for(const x of stores)save(i,x)
      return i
    }
    frames.push(step('寄存器从空集开始','入口处各变量都能从自己的内存槽取得。先逆扫出每行执行前后的活跃信息，再逐行发出目标指令。',draw(-1,program[0].args,'块入口活跃 '+fmt(uses[0].before.keys()),'entry',[])))
    for(const [k,{dst,args,op,text}] of program.entries()){
      index=k
      const {before,after}=uses[k]
      const pinned=new Set(args.map(owner).filter(i=>i>=0))
      const missing=unique(args.filter(a=>owner(a)<0))
      const next=[...after].map(([x,t])=>x+'→'+(t||'外')).join('  ')||'∅'
      frames.push(step('准备 '+text,missing.length?'还缺 '+missing.join('、')+'。保住已经就位的源操作数，优先挑选无需写回的寄存器。':'所有源操作数都已就位，无需重载。',draw(-1,[...args,dst],'本行之后的下一次使用    '+next,'prepare',args.map(a=>owner(a)<0?operand(a):reg(owner(a))))))
      for(const a of missing){
        const i=choose(before,pinned)
        ensure(!isVar(a)||memory.has(a),'无法找到 '+a+' 的最新值，请检查块入口。')
        const line='LD '+reg(i)+', '+operand(a)
        desc[i]=new Set([a])
        pinned.add(i)
        lines.push(line)
        frames.push(step(line,isVar(a)?'内存中有 '+a+' 的有效副本。加载后，寄存器和内存都能提供这个值。':'把常量 '+a+' 装入 '+reg(i)+'。以后可以重新装入，无需写回。',draw(i,args,'第 '+lines.length+' 条指令    已暂存 '+spill+' 次','LD',[operand(a)],reg(i))))
      }
      const [left,right]=args.map(owner)
      if(!op){
        if(dst!==args[0]){
          desc.forEach(set=>set.delete(dst))
          desc[left].add(dst)
          memory.delete(dst)
        }
        frames.push(step('让 '+dst+' 沿用 '+reg(left),dst===args[0]?'自赋值不改变任何描述符。':'把 '+dst+' 登记在源寄存器中，撤销旧位置记录。两个名字共享同一值，暂时不用生成传送指令。',draw(left,[...desc[left]],'复制不增加机器指令','alias',[reg(left)],reg(left))))
        continue
      }
      const to=choose(after,new Set(),dst,left)
      const line=mnemonic[op]+' '+reg(to)+', '+reg(left)+', '+reg(right)
      const evicted=[...desc[to]].filter(x=>x!==dst&&isVar(x))
      desc.forEach(set=>set.delete(dst))
      desc[to]=new Set([dst])
      memory.delete(dst)
      lines.push(line)
      const replaced=evicted.length?'被覆盖的 '+evicted.join('、')+' 已有内存副本或不再活跃。':'两个源先读完，再写目标。'
      frames.push(step(line,replaced+dst+' 的新值目前只在 '+reg(to)+'。',draw(to,[dst,...args],'第 '+lines.length+' 条指令    已暂存 '+spill+' 次',mnemonic[op],[reg(left),reg(right)],reg(to))))
    }
    index=program.length
    for(const x of outputs) if(!memory.has(x)){
      const i=owner(x)
      ensure(i>=0,'找不到出口变量 '+x+' 的最新副本。')
      save(i,x,true)
    }
    frames.push(step('共生成 '+lines.length+' 条指令','为了腾出寄存器，块内暂存了 '+spill+' 次。出口活跃变量均有最新的内存副本。切换寄存器数量，比较加载和写回次数。',
      table(['序号','目标指令'],lines.map((s,i)=>[String(i+1),s]),undefined,'出口活跃 '+fmt(outputs),'加载 '+lines.filter(x=>x.startsWith('LD')).length+' 次    写回 '+lines.filter(x=>x.startsWith('ST')).length+' 次')))
    return frames
  },
}

function parseGraph(source:string) {
  const parts=source.trim().split(/[\s,，]+/)
  ensure(parts.length<=16&&parts.every(e=>/^[a-z]{1,2}$/.test(e)&&e[0]!==e[1]),
    '每个冲突写两个不同的小写字母，如 ab。单个字母代表一个顶点，最多写 16 项。')
  const vertices=unique(parts.join('').split('')).sort()
  ensure(vertices.length<=7,'为让每条冲突边都看得清，请只保留 7 个以内的值。')
  const edges=parts.filter(s=>s.length===2).map(e=>e.split('').sort().join(''))
  ensure(edges.length===unique(edges).length,'冲突边是无向的，请去掉重复的边，如 ab 和 ba。')
  const neighbors=(v:string)=>edges.filter(e=>e.includes(v)).map(e=>e[0]===v?e[1]:e[0])
  return {vertices,edges,neighbors}
}
const colors:Tone[]=['blue','teal','violet','amber']
const allocation:Demo={
  title:'给冲突图分配寄存器',
  intro:'有边相连的两个值不能共用寄存器。把顶点依次压栈，再逆序放回。遇到所有度数都偏大的图，会发生什么？',
  controls:[
    select('可用颜色数',['2','3','4'],'regs'),
    input('冲突边','ab bc cd da','ab 表示 a 和 b 冲突。用空格隔开无向边，单个字母可加入孤立点。最多 7 个顶点、16 项。','source',72),
  ],
  presets:[
    sample('可共享的两端','uv vw'),
    sample('两色遇到三角形','uv vw uw'),
    sample('偶环仍能两色','ab bc cd da'),
    sample('四个值彼此冲突','ab ac ad bc bd cd',{regs:'3'}),
  ],
  how:'先移去度小于 k 的顶点。若找不到，就暂选高度顶点，回填时再试色。若贪心指派失败，穷举小图验证是否有其他合法指派。',
  build({source,regs}) {
    const {vertices,edges,neighbors}=parseGraph(source), k=+regs
    const present=new Set(vertices), stack:string[]=[], optimistic=new Set<string>()
    const assigned=new Map<string,number>(), spills=new Set<string>()
    const degree=(v:string)=>neighbors(v).filter(x=>present.has(x)).length
    const available=(v:string)=>range(k).filter(c=>!neighbors(v).some(x=>assigned.get(x)===c))
    function draw(hot='',footer=''):Figure&{allocation:AllocationState}{
      const nodes:Node[]=vertices.map((id,i)=>{
        const angle=2*Math.PI*i/vertices.length-(vertices.length===2?0:Math.PI/2)
        const c=assigned.get(id), removed=!present.has(id), spill=spills.has(id)
        return {id,label:id,x:vertices.length===1?50:50+37*Math.cos(angle),y:vertices.length===1?45:47+32*Math.sin(angle),
          active:hot===id,shape:'circle',tone:spill?'rose':removed?'gray':c===undefined?undefined:colors[c],
          note:spill?'待溢出':removed?optimistic.has(id)?'候选':'已移去':c!==undefined?reg(c):'度 '+degree(id),
        }
      })
      return {kind:'graph',nodes,plain:true,allocation:{
        count:k,stack:[...stack],candidates:[...optimistic],assignment:Object.fromEntries(assigned),spills:[...spills],
      },edges:edges.map(([from,to])=>({
        from,to,dashed:!present.has(from)||!present.has(to),active:!!hot&&(from===hot||to===hot)&&present.has(from)&&present.has(to),
      })),caption:'k = '+k+'    栈底 → 栈顶    '+(stack.map(x=>x+(optimistic.has(x)?'*':'')).join('  ')||'∅'),footer}
    }
    const frames=[step('画出 '+edges.length+' 条冲突边','每个顶点表示一个活跃区间。无向边表示两端同时需要保存，不能使用同一颜色。',draw('','可用寄存器 '+range(k).map(reg).join('、')))]
    while(present.size){
      const ordered=[...present].sort((a,b)=>degree(a)-degree(b))
      const stuck=degree(ordered[0])>=k
      const v=stuck?ordered.at(-1)!:ordered[0], d=degree(v)
      if(stuck) optimistic.add(v)
      stack.push(v)
      present.delete(v)
      frames.push(step((stuck?'暂选 ':'移去 ')+v+'，度为 '+d,stuck?'没有度小于 '+k+' 的顶点。先把 '+v+' 标为候选，放回时再看邻居实际用了几种颜色。':'放回时最多有 '+d+' 个已着色的邻居，因此至少还剩一种颜色。',draw(v,'剩余 '+present.size+' 个顶点    * 表示暂选的溢出候选')))
    }
    while(stack.length){
      const v=stack.pop()!, free=available(v)
      present.add(v)
      const used=unique(neighbors(v).filter(x=>assigned.has(x)).map(x=>reg(assigned.get(x)!)))
      if(free.length)assigned.set(v,free[0])
      else spills.add(v)
      frames.push(step(free.length?v+' → '+reg(free[0]):v+' 暂时无色可用',
        '相邻值已用 '+fmt(used)+'。'+(free.length?optimistic.has(v)?'候选顶点也有剩余颜色，这次不必溢出。':'选取编号最小的可用寄存器。':'当前指派已经占满所有颜色，先记作待溢出，再检查其他方案。'),
        draw(v,'可选颜色 '+fmt(free.map(reg)))))
    }
    if(spills.size){
      // Bounded to four colours and seven vertices. Distinguish a failed greedy
      // assignment from a genuine colouring obstruction without claiming optimal spills.
      const greedy=new Map(assigned)
      assigned.clear()
      function search(i:number):boolean{
        if(i===vertices.length)return true
        const v=vertices[i]
        for(const c of available(v)){
          assigned.set(v,c)
          if(search(i+1)) return true
          assigned.delete(v)
        }
        return false
      }
      if(search(0)){
        spills.clear()
        frames.push(step('换一种着色，所有值都能放下','尝试其他合法颜色后找到完整指派。刚才的失败只说明贪心选择没有成功。',draw('','已逐边检查，不存在同色冲突')))
      } else {
        greedy.forEach((v,x)=>assigned.set(x,v))
        frames.push(step('这张图无法用 '+k+' 色覆盖','穷举合法选择仍无法给全部顶点着色。可把 '+fmt(spills)+' 作为溢出候选，重写加载与保存后重新构图。这里没有求最少溢出数。',draw('','待重写 '+fmt(spills))))
        return frames
      }
    }
    const summary=range(k).flatMap(i=>{
      const names=vertices.filter(v=>assigned.get(v)===i)
      return names.length?[reg(i)+' '+fmt(names)]:[]
    })
    frames.push(step('用 '+summary.length+' 只寄存器完成指派','每条边的两端都分到了不同寄存器。没有冲突边的值允许共用一个位置。',draw('',summary.join('    '))))
    return frames
  },
}

export const registers:Record<string,Demo>={'8.6':generator,'8.8':allocation}
