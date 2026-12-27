import { ensure, input, range, row, select, step, table, trace, type Demo, type Frame } from '../model'
import { cells, mnemonic, sample } from './shared'
import { expression, parse, post, tree, treeName, type Expr } from './tree'
import { withProcessor } from './registers'

const reg=(i:number)=>'R'+i
const literal=(n:Expr)=>/^\d/.test(n.op)
const atom=(n:Expr)=>literal(n)?'#'+n.op:n.op
export type AddressState={
  base:string; index?:string; scale:number; offset:number; fused:string[]
  field?:'offset'|'scale'; result?:string; line?:string
}
const selectInstruction:Demo={
  title:'把地址子树折进加载指令',
  intro:'读取地址 b+i×4+12 处的值。目标机一次能覆盖哪些运算？试试把位移改大，或把比例因子改成 3。',
  controls:[
    select('加载指令',['比例变址','带位移','普通加载']),
    input('地址表达式','b+i*4+12','输入 Load 的地址部分。支持单字母、0 到 99 的整数、+ - * / 和圆括号，至多 6 个操作数、3 层运算。','source',80),
  ],
  presets:[
    sample('只折叠位移','b+12',{mode:'带位移'}),
    sample('位移超出范围','b+i*4+16'),
    sample('比例不合规','b+i*3+12'),
    sample('比例恰为八','b+i*8'),
  ],
  how:'图中只画 Load 的地址子树。加载可选 0 至 15 的位移和 1、2、4、8 的比例。模板只按图中左右次序匹配。算术指令可带两位非负立即数，R 为虚拟寄存器。',
  build({mode,source}){
    const root=parse(source), fused=new Set<string>(), notes=new Map<string,string>()
    let base=root, index:Expr|undefined, scale=1, offset=0
    const draw=(hot:string[],footer:string,field?:AddressState['field'],line?:string,result?:string)=>({...tree(root,{
      hot,done:notes.keys(),notes,caption:'Load('+treeName(root)+')    '+mode,footer,
      tint:n=>fused.has(n.id)?'violet':notes.has(n.id)?'teal':undefined,
    }),address:{base:base.id,index:index?.id,scale,offset,fused:[...fused],field,result,line} satisfies AddressState})
    const frames=[step('从 Load 向下匹配','普通加载只接收一个寄存器地址。较大的模板还能接收位移或带比例的下标。先核对形状，再检查常量能否编码。',draw([root.id],'紫色为将并入加载的地址运算'))]
    if(mode!=='普通加载'){
      const [a,d]=base.kids
      if(base.op==='+'&&literal(d)){
        const ok=+d.op<=15
        if(ok) {
          offset=+d.op
          fused.add(base.id)
          fused.add(d.id)
          notes.set(d.id,'位移')
          base=a
        }
        frames.push(step(ok?'位移 '+d.op+' 可以直接编码':'位移 '+d.op+' 超出 4 位范围',
          ok?'右孩子是常量，且在 0 到 15 之间。把这一层加法和常量交给加载指令。':'虽然匹配了 Add(地址, 常量)，但这里的位移字段放不下。保留显式加法。',
          draw([root.id,d.id],ok?'LD 继承位移 '+offset:'模板的属性检查未通过','offset')))
      } else frames.push(step('没有可并入的常量位移','最外层没有形如 地址 + 常量 的结构。加载使用零位移。',draw([root.id],'位移 0','offset')))
    }
    if(mode==='比例变址'){
      const [b,product]=base.kids
      if(base.op==='+'&&product.op==='*'&&literal(product.kids[1])){
        const [i,k]=product.kids, ok=[1,2,4,8].includes(+k.op)
        const ids=[base.id,product.id,k.id]
        if(ok){
          scale=+k.op
          index=i
          base=b
          ids.forEach(id=>fused.add(id))
          notes.set(k.id,'比例')
        }
        frames.push(step(ok?'匹配 基址 + 下标 × '+k.op:'不能直接乘以 '+k.op,
          ok?'基址和下标各需一个寄存器。加载指令内部完成这次乘法和加法。':'比例字段只支持 1、2、4、8。这个模板无法覆盖乘法，仍可利用已经匹配的位移。',draw(ids,ok?'剩余子树  '+treeName(b)+' 和 '+treeName(i):'保留显式乘法和加法','scale')))
      } else frames.push(step('没有匹配比例变址','当前地址不具备 基址 + 下标 × 常量 的形状。继续计算尚未覆盖的地址部分。',draw([base.id],'剩余子树  '+treeName(base),'scale')))
    }
    const lines:string[]=[]
    function emit(n:Expr):string{
      const [a,b]=n.kids
      const x=a?emit(a):'', y=b?literal(b)?atom(b):emit(b):''
      const dest=reg(lines.length)
      const line=a?mnemonic[n.op]+' '+dest+', '+x+', '+y:'LD '+dest+', '+atom(n)
      lines.push(line)
      notes.set(n.id,dest)
      if(b&&literal(b)) notes.set(b.id,atom(b))
      frames.push(step(line,a?'把 '+treeName(n)+' 归约为 '+dest+'，外层模板可以直接引用这个结果。':'先把 '+n.op+' 装进寄存器。每个模板的输入要符合指令要求。',draw([n.id],line,undefined,line)))
      return dest
    }
    const b=emit(base), i=index?emit(index):undefined, dest=reg(lines.length)
    const address=(offset?offset.toString():'0')+'('+b+(i?', '+i+', '+scale:'')+')'
    const last='LD '+dest+', '+address
    lines.push(last)
    frames.push(step(last,'有效地址为 '+b+(i?' + '+i+' × '+scale:'')+' + '+offset+'。从该地址读取内容，放入 '+dest+'。',draw(fused.size?[...fused]:[root.id],last,undefined,last,dest)))
    frames.push(step('用 '+lines.length+' 条指令完成加载','最后一条指令同时覆盖了 '+post(root).filter(n=>n.kids.length&&fused.has(n.id)).length+' 个地址运算。切换寻址方式，观察相同的输入树怎样得到另一组覆盖。',
      table(['行','目标指令'],lines.map((line,i)=>[String(i+1),line]),lines.length-1,'结果 '+dest+' = M['+source+']','寻址方式    '+mode)))
    return frames
  },
}

// Shared target for the two expression evaluators. A caller supplies a register
// pool so the left and right operand positions never depend on evaluation order.
function emitter(frames:Frame[],capacity:number,source:string,root:Expr){
  const pool=range(capacity), state=pool.map(()=>''), slots=new Map<string,string>()
  const inputs=[...new Set(post(root).filter(n=>!n.kids.length&&!literal(n)).map(n=>n.op))]
  const lines:string[]=[]
  let stores=0, peak=0
  function record(line:string,why:string,hot:number,op:string,reads:string[],write=reg(hot)){
    lines.push(line)
    peak=Math.max(peak,state.filter(Boolean).length)
    frames.push(step(line,why,withProcessor(trace([
      row('寄存器',state.map((v,i)=>reg(i)+'='+(v||'—')),[hot],'teal'),
      row('暂存槽',cells([...slots].map(([k,v])=>k+'='+v)),[],'amber'),
      row('发出',line,[0]),
    ],source,'第 '+lines.length+' 条指令    已暂存 '+stores+' 次'),{
      registers:state.map(v=>v?[v]:[]),memory:[...inputs.map(name=>({name})),...[...slots].map(([name,value])=>({name,value}))],
      op,reads,write,emitted:line,
    })))
  }
  function load(n:Expr,i:number,why:string){
    state[i]=n.op
    record('LD '+reg(i)+', '+atom(n),why,i,'LD',[atom(n)])
    return i
  }
  function store(i:number){
    const dest='tmp'+(++stores)
    slots.set(dest,state[i])
    const name=state[i]
    state[i]=''
    record('ST '+dest+', '+reg(i),'把 '+name+' 交给独立的临时槽。'+reg(i)+' 现在可以供其他子树使用。',i,'spill',[reg(i)],dest)
    return dest
  }
  function reload(slot:string,i:number){
    state[i]=slots.get(slot)!
    slots.delete(slot)
    record('LD '+reg(i)+', '+slot,'另一侧已经就绪。把先前保存的 '+state[i]+' 装回 '+reg(i)+'，这个槽可以释放。',i,'LD',[slot])
    return i
  }
  function combine(n:Expr,left:number,right:number|string,why:string){
    const operand=typeof right==='number'?reg(right):right
    const line=mnemonic[n.op]+' '+reg(left)+', '+reg(left)+', '+operand
    if(typeof right==='number')state[right]=''
    else slots.delete(right)
    state[left]=treeName(n)
    record(line,why,left,mnemonic[n.op],[reg(left),operand])
    return left
  }
  function finish(i:number,footer:string,why:string) {
    frames.push(step('结果留在 '+reg(i)+'，共 '+lines.length+' 条指令',why,table(
      ['行','生成的指令'],lines.map((line,j)=>[String(j+1),line]),lines.length-1,
      reg(i)+' = '+state[i],footer+'    暂存 '+stores+' 次    峰值 '+peak+' 只寄存器',
    )))
  }
  return {pool,lines,load,store,reload,combine,finish}
}
const other=(pool:number[],i:number)=>pool.filter(x=>x!==i)
const largeTree=(initial:string)=>expression(initial,undefined,8)
const labels:Demo={
  title:'先标出 Ershov 数，再安排求值顺序',
  intro:'先算左边还是右边，会影响需要同时保存的结果数。先给每个子树标号，再看寄存器不足时哪一步需要临时槽。',
  controls:[select('寄存器数',['2','3','4'],'regs'),largeTree('(a+b)-(c+d)')],
  presets:[
    sample('先算右侧','a-(b*c)'),
    sample('等高的树','(a+b)*(c-d)',{regs:'3'}),
    sample('嵌套暂存','((a+b)*(c+d))-((e+f)*(g+h))'),
    sample('链式求值','((a+b)+c)+d'),
  ],
  how:'每片叶子都要加载。二元运算必须使用两个寄存器，结果可覆盖其中一个。假定运算有定义且无副作用。即使先计算右边，减法和除法也须保持原操作数次序。',
  build({source,regs}){
    const root=parse(source,false,8), k=+regs
    const need=new Map<string,number>(), notes=new Map<string,string>()
    const label=(n:Expr)=>need.get(n.id)!
    const draw=(hot:string[],footer:string)=>({...tree(root,{
      hot,notes,done:need.keys(),upward:true,caption:source+'    可用寄存器 '+regs,footer,
      tint:n=>label(n)>k?'amber':undefined,
    }),ershov:Object.fromEntries(need)})
    const frames=[step('从叶子向上标号','标号是单独计算这棵子树、且不把临时结果写入内存时所需的最少寄存器数。',draw([],'叶子记 1    两侧相同加 1    不同取较大值'))]
    for(const n of post(root)){
      const [l,r]=n.kids
      const a=l?label(l):0,b=r?label(r):0
      const value=a===b?a+1:Math.max(a,b)
      need.set(n.id,value)
      notes.set(n.id,'E = '+value)
      const why=!l?'叶子 '+n.op+' 装入一只寄存器即可。':a===b?'两边各需要 '+a+' 只。算第二边时，第一边的结果要多占一只。':'先算需求为 '+value+' 的'+(a>b?'左':'右')+'子树。留住结果以后，剩余寄存器仍足够算另一边。'
      frames.push(step(treeName(n)+' 的标号为 '+value,why,draw([n.id],!l?'叶子    E = 1':a===b?a+' = '+b+'    E = '+a+' + 1':'max('+a+', '+b+') = '+value)))
    }
    const minimum=label(root)
    frames.push(step('无溢出需要 '+minimum+' 只寄存器',k<minimum?'只有 '+k+' 只，必须借助临时槽。琥珀色子树的标号超过了机器容量。':'现有寄存器足够。若两棵子树标号相等，约定先算左侧。',draw([root.id],'根标号 '+minimum+'    可用 '+k)))
    const target=emitter(frames,k,source,root)
    function generate(n:Expr,pool:number[],why:string):number{
      if(!n.kids.length)return target.load(n,pool[0],why)
      const [l,r]=n.kids, rightFirst=label(r)>label(l)
      const [one,two]=rightFirst?[r,l]:[l,r]
      let first=generate(one,pool,rightFirst?'右侧需求更大，先算 '+treeName(one)+'。':'按标号优先处理左侧的 '+treeName(one)+'。')
      const temp=label(two)>=pool.length?target.store(first):undefined
      const second=generate(two,temp?pool:other(pool,first),temp?'先前结果已暂存，可以重新使用整组寄存器。':'保留 '+reg(first)+'，用剩余寄存器装入 '+two.op+'。')
      if(temp)first=target.reload(temp,other(pool,second)[0])
      const [a,b]=rightFirst?[second,first]:[first,second]
      return target.combine(n,a,b,(rightFirst?'虽然先算了右侧，仍须按原左右顺序取值。':'两个输入均已就位。')+reg(a)+' 保存 '+treeName(n)+'。')
    }
    const result=generate(root,target.pool,'这棵树只有一片叶子，加载后即可返回。')
    target.finish(result,'根标号 '+minimum,k<minimum?'临时写回和重载补足了寄存器容量。把可用数提高到根标号，再比较指令条数。':'所有临时结果都在寄存器中完成交接，每个树结点恰好对应一条指令。')
    return frames
  },
}

type Order='leaf'|'memory'|'left'|'right'
type Plan={cost:number;order:Order}
export type CostRow={left?:number;right?:number;choices:Plan[]}
const display:Record<Order,string>={leaf:'加载',memory:'右侧在内存',left:'先左后右',right:'先右后左'}
const dynamic:Demo={
  title:'用代价向量选出最短指令序列',
  intro:'让机器的右操作数可以直接读取内存。为每棵子树保留不同寄存器预算下的最低代价，再从根回溯出实际代码。',
  controls:[select('机器寄存器数',['2','1','3'],'regs'),largeTree('(x+y)*(u-v)')],
  presets:[
    sample('只有一只寄存器','(x+y)*(u-v)',{regs:'1'}),
    sample('先算右边更省','a-((b+c)*(d+e))'),
    sample('先写回两个子式','((a+b)*(c+d))-((e+f)*(g+h))',{regs:'1'}),
    sample('叶子可直接读取','(x+y)+z'),
  ],
  how:'每条指令计 1。左操作数必须在寄存器，右侧也可用内存或立即数。C[i] 要求结果留在寄存器，i≥1。C[0] 允许用整机寄存器预先求值并写回。变量和常量原本即可直接取得。',
  build({source,regs}){
    const root=parse(source,false,8), k=+regs, budgets=range(k).map(i=>i+1)
    const plans=new Map<string,Plan[]>(), data:string[][]=[], costRows:CostRow[]=[]
    const cost=(n:Expr,i:number)=>plans.get(n.id)![i].cost
    const draw=(footer:string)=>({...table(['子树','C[0]',...budgets.map(i=>'C['+i+']'),'用 '+k+' 只时'],data.map(r=>r.slice()),data.length-1,'C[0] 为内存结果    C[i] 为寄存器结果',footer),costs:costRows.slice()})
    const frames=[step('先明确结果要交到哪里','若父指令能直接读内存，就不必为右边的叶子单独发出 LD。对每个结点分别记录内存与寄存器方案。',tree(root,{caption:source,footer:'每条指令代价 1    整机寄存器 '+k+' 只'}))]
    const order=post(root)
    const overview=frames[0].fig
    if(overview.kind==='graph')for(const node of overview.nodes)node.jump=order.findIndex(n=>n.id===node.id)+1
    for(const n of order){
      const [l,r]=n.kids, choices:Plan[]=[]
      let comparison=''
      for(const i of budgets){
        if(!l){choices[i]={cost:1,order:'leaf'}; continue}
        const options:Plan[]=[{order:'memory',cost:cost(r,0)+cost(l,i)+1}]
        if(i>1){
          options.push({order:'left',cost:cost(l,i)+cost(r,i-1)+1})
          options.push({order:'right',cost:cost(r,i)+cost(l,i-1)+1})
        }
        choices[i]=options.reduce((best,p)=>p.cost<best.cost?p:best)
        if(i===k) comparison=options.map(p=>display[p.order]+' '+p.cost).join('    ')
      }
      choices[0]={cost:l?choices[k].cost+1:0,order:'memory'}
      plans.set(n.id,choices)
      costRows.push({left:l?order.indexOf(l):undefined,right:r?order.indexOf(r):undefined,choices})
      const vector=choices.map(c=>String(c.cost))
      data.push([treeName(n),...vector,display[choices[k].order]])
      const why=!l?'直接读取 '+atom(n)+' 不需要提前计算。若要求结果在寄存器，就要一条 LD。':
        '只用一只时，右侧直接取值的代价为 '+cost(r,0)+'，左侧为 '+cost(l,1)+'，再加一条运算。'+(k>1?'用 '+k+' 只时选“'+display[choices[k].order]+'”。':'')+'结果若存入内存还需一次写回。'
      frames.push(step(treeName(n)+' → ('+vector.join(', ')+')',why,draw(comparison||'已有直接操作数    加载代价 1')))
    }
    const selected=(n:Expr,i:number)=>plans.get(n.id)![i].order
    const saveFirst:Expr[]=[]
    // A C[0] child can require the whole machine even when its consumer has a
    // smaller budget. Hoist all such subtrees, in dependency order, before any
    // ancestor register result is kept live.
    function collect(n:Expr,i:number){
      const [l,r]=n.kids
      if(!l)return
      const order=selected(n,i)
      if(order==='memory'){
        if(r.kids.length){collect(r,k); saveFirst.push(r)}
        collect(l,i)
      } else {
        collect(l,order==='left'?i:i-1)
        collect(r,order==='left'?i-1:i)
      }
    }
    collect(root,k)
    const goal=cost(root,k), vector=plans.get(root.id)!.map(p=>p.cost).join(', ')
    frames.push(step('回溯 C['+k+'] = '+goal,saveFirst.length?'先按依赖顺序计算选作内存操作数的子树，每次都能用全机寄存器。再从根的选择安排剩余计算。':'没有中间结果需要预存。每次保留一侧的结果时，另一侧的可用寄存器数减一。',draw('预先写回  '+(saveFirst.map(treeName).join(' → ')||'无'))))
    const target=emitter(frames,k,source,root), slots=new Map<string,string>()
    function generate(n:Expr,pool:number[]):number{
      const [l,r]=n.kids, order=selected(n,pool.length)
      if(!l)return target.load(n,pool[0],'这一位置要求结果在寄存器。把 '+n.op+' 装入 '+reg(pool[0])+'。')
      if(order==='memory'){
        const left=generate(l,pool)
        const right=r.kids.length?slots.get(r.id)!:atom(r)
        return target.combine(n,left,right,'直接使用 '+right+' 作为右操作数，保留左侧的寄存器作为目标。')
      }
      const firstLeft=order==='left'
      const first=generate(firstLeft?l:r,pool)
      const second=generate(firstLeft?r:l,other(pool,first))
      return target.combine(n,firstLeft?first:second,firstLeft?second:first,display[order]+'。取原来的左、右操作数，覆盖左侧的寄存器。')
    }
    for(const n of saveFirst)slots.set(n.id,target.store(generate(n,target.pool)))
    const result=generate(root,target.pool)
    ensure(goal===target.lines.length,'指令计数与根结点的代价不一致，请重新检查求值顺序。')
    target.finish(result,'根向量 ('+vector+')','实际发出 '+goal+' 条指令，与根结点的最小成本一致。这个最优性限于上述指令模板和无副作用的表达式树。')
    return frames
  },
}

export const selection:Record<string,Demo>={'8.9':selectInstruction,'8.10':labels,'8.11':dynamic}
