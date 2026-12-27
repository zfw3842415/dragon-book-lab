import { ensure, input, num, range, row, select, step, table, trace, type Demo, type Figure, type Frame } from '../model'
import { cells, code, mnemonic, sample, unique } from './shared'
import { expression, parse, post, tree, treeName, type Expr } from './tree'
import { withProcessor } from './registers'

const architecture:Demo = {
  title:'把表达式送到两种目标机',
  intro:'同一份中间表示，在栈机上操作栈顶，在寄存器机上明确选择位置。观察隐含操作数和寻址能力的影响。',
  controls:[select('目标机',['栈机','寄存器机']),expression('(a+b)*(c-2)')],
  presets:[sample('一个复杂右子树','a-(b*c)'),sample('连续运算','a+b+c+d'),sample('两个乘积','a*b+c*d')],
  how:'都按左子树先算，结果留在机器内部。寄存器机允许右操作数直接使用变量或常量。这里比较指令条数和峰值槽数，不推断实际速度。',
  build({source,mode}) {
    const root=parse(source), registers=mode==='寄存器机'
    const values:string[]=[], lines:string[]=[]
    const emittedAt=new Map<string,number>()
    let peak=0
    const frames=[step('先固定目标机约定',registers?'每个中间结果占用一只寄存器。运算可以覆盖左输入，右侧叶子可以直接从内存或立即数取得。':'每条二元指令依次弹出右、左操作数，按原顺序计算后压入一个结果。',tree(root,{caption:source}))]
    const memory=unique(post(root).filter(n=>!n.kids.length&&/^[a-z]$/.test(n.op)).map(n=>n.op))
    const slot=(i:number)=>(registers?'R':'S')+i
    const draw=(op:string,reads:string[]=[],write?:string):Figure=>withProcessor(trace([
      row(registers?'寄存器':'求值栈',cells(values.map((v,i)=>registers?'R'+i+'='+v:v)),[values.length-1],'teal'),
      ...lines.slice(-3).map((line,i,ls)=>row(String(lines.length-ls.length+i+1),line,i===ls.length-1?[0]:[])),
    ],source,'指令 '+lines.length+' 条    峰值 '+peak+' 个'+(registers?'寄存器':'栈槽')),{
      registers:values.map(v=>[v]),stack:!registers,memory:memory.map(name=>({name})),
      op,reads,write,emitted:write?lines.at(-1):undefined,
    })
    const operand=(n:Expr)=>/^\d/.test(n.op)?'#'+n.op:n.op
    function emit(n:Expr){
      const [left,right]=n.kids
      if(!left){
        const line=registers?'LD R'+values.length+', '+operand(n):'PUSH '+operand(n)
        values.push(n.op)
        lines.push(line)
        peak=Math.max(peak,values.length)
        emittedAt.set(n.id,frames.length)
        frames.push(step(line,'把 '+n.op+' 放入'+(registers?'下一只空闲寄存器。':'求值栈的顶部。'),draw(registers?'LD':'PUSH',[operand(n)],slot(values.length-1))))
        return
      }
      const base=values.length, direct=registers&&!right.kids.length
      emit(left)
      if(!direct) emit(right)
      const rightOp=direct?operand(right):'R'+(base+1)
      const line=mnemonic[n.op]+(registers?' R'+base+', R'+base+', '+rightOp:'')
      values.splice(base,values.length-base,treeName(n))
      lines.push(line)
      emittedAt.set(n.id,frames.length)
      if(direct)emittedAt.set(right.id,frames.length)
      frames.push(step(line,direct?'把右边的叶子 '+right.op+' 编码为直接操作数，省去一条单独加载指令。':registers?'目标寄存器覆盖左输入，右输入的寄存器随即释放。':'从栈顶取出两个输入，把 '+treeName(n)+' 的结果压回。',draw(mnemonic[n.op],[slot(base),direct?rightOp:slot(base+1)],slot(base))))
    }
    emit(root)
    const overview=frames[0].fig
    if(overview.kind==='graph')for(const node of overview.nodes)node.jump=emittedAt.get(node.id)
    frames.push(step(mode+' 共生成 '+lines.length+' 条指令','峰值占用 '+peak+' 个'+(registers?'寄存器':'求值栈位置')+'。指令集不同，每条指令的编码长度和访存次数也可能不同。',draw('result')))
    return frames
  },
}

type Op = 'LD'|'ST'|'ADD'|'SUB'|'MUL'
type Instr = {op:Op; args:string[]}
const isReg=(s:string)=>/^R[0-3]$/.test(s)
const isName=(s:string)=>/^[a-z]$/.test(s)
const isImm=(s:string)=>/^#-?\d{1,3}$/.test(s)
const asmInput=(source:string)=>code('目标代码',source,'每行一条。LD R0,a 或 LD R0,#2，ST x,R0。ADD、SUB、MUL 使用目标寄存器、左寄存器、右寄存器或立即数。最多 8 行。')
const memoryInput=()=>input('内存初值','a=7 b=4','单个小写字母代表地址，用空格分隔赋值，整数范围 −999 到 999。未填写的位置初始为 0。','memory',80)
function assembly(source:string):Instr[] {
  const lines=source.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  ensure(lines.length>=1&&lines.length<=8,'目标程序应包含 1 至 8 条指令。')
  return lines.map((line,i)=>{
    const match=line.match(/^(LD|ST|ADD|SUB|MUL)\s+(.+)$/i)
    ensure(match,'第 '+(i+1)+' 条指令需要 LD、ST、ADD、SUB 或 MUL。')
    const op=match[1].toUpperCase() as Op
    const args=match[2].split(/[,，]/).map(s=>s.trim().replace(/^r(\d)$/,'R$1'))
    const [x,a,b]=args
    const valid=op==='LD' ? args.length===2 && isReg(x)&&(isName(a)||isImm(a))
      :op==='ST' ? args.length===2 && isName(x)&&isReg(a)
      :args.length===3 && isReg(x)&&isReg(a)&&(isReg(b)||isImm(b))
    ensure(valid,'第 '+(i+1)+' 条指令操作数有误。使用 R0 到 R3、单字母地址和 # 开头的三位以内整数。')
    return {op,args}
  })
}
const asText=(x:Instr)=>x.op+' '+x.args.join(', ')
const cost=(x:Instr)=>1+x.args.filter(a=>!isReg(a)).length
const price=(code:Instr[])=>code.reduce((acc,i)=>acc+cost(i),0)

function initialMachine(s:string,ops:Instr[]) {
  const registers=range(4).map(i=>'R'+i), memory=unique(ops.flatMap(i=>i.args.filter(isName))).sort()
  const state=new Map<string,number>([...registers,...memory].map(k=>[k,0]))
  const assigned=new Set<string>()
  for(const pair of s.trim().split(/[\s,，]+/).filter(Boolean)){
    const m=pair.match(/^([a-z])=(-?\d{1,3})$/)
    ensure(m,'内存初值请写成 a=2 b=-3，每个数的绝对值不超过 999。')
    ensure(!assigned.has(m[1]),'地址 '+m[1]+' 的初值重复。')
    assigned.add(m[1])
    if(memory.includes(m[1]))state.set(m[1],+m[2])
  }
  return {registers,memory,state}
}

function execute(instr:Instr,state:Map<string,number>) {
  const [x,a,b]=instr.args
  const get=(s:string)=>isImm(s)?+s.slice(1):state.get(s)!
  const v=instr.op==='ADD'?get(a)+get(b):instr.op==='SUB'?get(a)-get(b):instr.op==='MUL'?Math.imul(get(a),get(b)):get(a)
  state.set(x,v|0)
  return x+' = '+(v|0)
}
const asm= 'LD R0,a\nLD R1,b\nADD R0,R0,R1\nMUL R0,R0,#2\nST x,R0'
const targetMachine:Demo = {
  title:'单步执行目标指令，累计代价',
  intro:'编辑一段目标代码，追踪寄存器、内存与指令成本。比较寄存器操作数和立即数需要的额外编码。',
  controls:[asmInput(asm),memoryInput()],
  presets:[
    sample('直接加常量','LD R0,a\nADD R1,R0,#3\nST x,R1'),
    sample('先加载常量','LD R0,a\nLD R1,#3\nADD R1,R0,R1\nST x,R1'),
    sample('覆盖左操作数','LD R2,b\nSUB R2,R2,#7\nST b,R2'),
  ],
  how:'指令本身计 1，每个立即数或直接地址另计 1，寄存器不加价。采用 32 位有符号整数，溢出按低 32 位保留，寄存器初值为 0。',
  build({source,memory}){
    const instructions=assembly(source), {registers,memory:locations,state}=initialMachine(memory,instructions)
    let total=0
    const display=(x:string)=>x+'='+state.get(x)
    const draw=(index:number,hot='')=>withProcessor(trace([
      row('指令',index<0?'等待执行':asText(instructions[index]),index<0?[]:[0]),
      row('寄存器',registers.map(display),registers.includes(hot)?[registers.indexOf(hot)]:[],'teal'),
      row('内存',cells(locations.map(display)),locations.includes(hot)?[locations.indexOf(hot)]:[],'violet'),
      row('累计代价',String(total),[0],'amber'),
    ],'第 '+(index+1)+' / '+instructions.length+' 条    每条指令基础代价 1','执行 '+(index+1)+' 条    代价 '+total),{
      registers:registers.map(r=>[String(state.get(r))]),memory:locations.map(name=>({name,value:String(state.get(name))})),
      op:index<0?'entry':instructions[index].op,reads:instructions[index]?.args.slice(1)??[],
      write:hot||undefined,emitted:index<0?undefined:asText(instructions[index]),cost:total,
    })
    const frames=[step('装入内存初值','这里只显示程序会访问的地址。每条指令先读取全部源操作数，最后更新目标。',draw(-1))]
    instructions.forEach((ins,i)=>{
      const assignment=execute(ins,state), c=cost(ins)
      total+=c
      frames.push(step(asText(ins),assignment+'。'+(c===1?'操作数都是寄存器，本条代价为 1。':'基础代价 1，加一个'+(ins.args.some(isImm)?'立即数':'直接地址')+'，本条代价为 '+c+'。'),draw(i,ins.args[0])))
    })
    return frames
  },
}

const returnSlots:Demo = {
  title:'递归调用会把返回地址写到哪里？',
  intro:'main 调用 f，f 还可以再次调用自己。比较每次调用独占一个帧，和所有调用共用一个静态槽的后果。',
  controls:[
    select('分配方式',['栈式分配','静态分配']),num('同时活动的 f',3,1,5),num('起始地址',800,128,2048,'base'),
  ],
  how:'帧向高地址增长，每帧 16 字节，偏移 0 保存返回地址，偏移 4 保存局部变量。main 的返回点为 104，f 中递归调用的返回点为 208。',
  build({mode,n,base}){
    const fixed=mode==='静态分配', saved=new Map<number,number>(), frames:Frame[]=[]
    const address=(i:number)=>+base+(fixed?0:16*i)
    const draw=(i:number,footer:string):Figure=>({
      kind:'memory',vertical:true,title:mode+'    活动层数 '+(i+1),
      slots:[...saved].reverse().map(([a,pc])=>({label:'@'+a+'  返回 '+pc,tone:'blue',hot:a===address(i)})),
      side:[
        row('本层帧基址',String(address(i)),[0]),
        row('局部变量地址',address(i)+' + 4 = '+(address(i)+4),[0],'teal'),
        row('应返回',i?'208':'104',[0],'violet'),
      ],footer,
    })
    for(let i=0;i<+n;i++){
      const a=address(i),pc=i?208:104, old=saved.get(a)
      saved.set(a,pc)
      frames.push(step('第 '+(i+1)+' 层写入返回点 '+pc,
        old===undefined?'在基址 '+a+' 处保存返回点。局部变量用基址加固定偏移来寻址。':'地址 '+a+' 已经属于外层调用。再次写入会覆盖原返回点 '+old+'，局部变量也会重叠。',
        draw(i,'M['+a+'] ← '+pc)))
    }
    for(let i=+n-1;i>=0;i--){
      const a=address(i),pc=saved.get(a)!,expected=i?208:104
      if(pc!==expected){
        frames.push(step('错误返回到 '+pc,'外层本该回到 main 的 104。静态槽已经被递归调用改写，控制将错误地回到 f 内部。',draw(i,'期望 '+expected+'    实际 '+pc)))
        break
      }
      frames.push(step('第 '+(i+1)+' 层返回 '+pc,'从 M['+a+'] 取出返回点。'+(i?'继续执行调用者 f 的后续代码。':'准确回到了 main。'),draw(i,'PC ← M['+a+'] = '+pc)))
      if(!fixed) saved.delete(a)
    }
    return frames
  },
}

type Edit = {at:number; take:number; put:Instr[]; reason:string; title:string}
function findEdit(program:Instr[]):Edit|undefined {
  for(let at=0;at<program.length;at++){
    const {op,args:[x,a,b]}=program[at],next=program[at+1]
    if(op==='ST'&&next?.op==='LD'&&next.args[0]===a&&next.args[1]===x)
      return {at:at+1,take:1,put:[],title:'删去刚写回后的重载',reason:'刚把 '+a+' 存到 '+x+'，寄存器仍持有同一个值。紧接着从原地址重载不会改变它。'}
    if(op==='LD'&&next?.op==='ST'&&next.args[0]===a&&next.args[1]===x)
      return {at:at+1,take:1,put:[],title:'删去原值写回',reason:'刚从 '+a+' 读入 '+x+'，值还没有变化。把它存回同一普通地址不会改变内存。'}
    if(x===a && (((op==='ADD'||op==='SUB')&&b==='#0') || (op==='MUL'&&b==='#1')))
      return {at,take:1,put:[],title:'删除恒等运算',reason:'输入和目标是同一只寄存器，恒等运算不会改变结果，机器也没有需要维护的条件码。'}
    if(op==='MUL'&&b==='#2')
      return {at,take:1,put:[{op:'ADD',args:[x,a,a]}],title:'把乘二改为相加',reason:'在 32 位回绕算术下，x × 2 与 x + x 逐位一致。使用两个寄存器源字段可以省掉立即数的代价。'}
  }
}

const peephole:Demo={
  title:'移动窥孔，寻找可以改写的短序列',
  intro:'把相邻指令的读写对象对齐，尝试删除冗余访存、消除恒等运算或降低运算代价。',
  controls:[
    asmInput('LD R0,a\nADD R0,R0,#0\nST x,R0\nLD R0,x\nMUL R0,R0,#2\nST y,R0'),
    memoryInput(),
  ],
  presets:[
    sample('窗口重新相邻','LD R1,b\nMUL R1,R1,#1\nST b,R1'),
    sample('两个寄存器不可互换','LD R0,a\nST x,R0\nLD R1,x\nADD R2,R1,#0'),
    sample('改用寄存器加法','LD R0,a\nMUL R2,R0,#2'),
  ],
  how:'限定为基本块内的普通非易失内存，没有别名、副作用或条件码。采用 32 位回绕整数。每条指令计 1，立即数与直接地址各另计 1。',
  build({source,memory}){
    const before=assembly(source), after=before.slice(), initial=initialMachine(memory,before)
    const draw=(focus:number,footer:string)=>table(
      ['行','指令','代价'],after.length?after.map((ins,i)=>[String(i+1),asText(ins),String(cost(ins))]):[['—','空序列','0']],focus,
      '原代价 '+price(before)+'    当前代价 '+price(after),footer,
    )
    const frames=[step('从第一条指令开始扫描','只查看当前指令及紧邻指令。每次改写后重新扫描，原本分隔的访存也可能成为邻居。',draw(0,'窗口宽度至多两条'))]
    for(let e=findEdit(after);e;e=findEdit(after)){
      const old=asText(after[e.at])
      frames.push(step('命中第 '+(e.at+1)+' 条',e.reason,draw(e.at,'准备改写  '+old)))
      after.splice(e.at,e.take,...e.put)
      frames.push(step(e.title,'本次'+(e.put.length?'替换为 '+asText(e.put[0])+'。':'删除 '+old+'。')+'重新检查缩短或变化后的窗口。',draw(Math.min(e.at,after.length-1),'累计节省 '+(price(before)-price(after)))))
    }
    const run=(ops:Instr[])=>{
      const state=new Map(initial.state)
      ops.forEach(i=>execute(i,state))
      return state
    }
    const a=run(before), b=run(after)
    ensure([...a].every(([k,v])=>b.get(k)===v),'本次改写未保持程序的最终状态。')
    const summary=initial.memory.length?initial.memory.map(x=>x+'='+b.get(x)).join('  '):'寄存器状态一致'
    frames.push(step('代价 '+price(before)+' → '+price(after),'已没有符合三类规则的指令。用给定初值分别执行两段代码，全部寄存器和内存终值一致。改写的通用正确性来自各条规则的前提。',draw(-1,summary)))
    return frames
  },
}

export const machines: Record<string,Demo> = {
  '8.1':architecture,'8.2':targetMachine,'8.3':returnSlots,'8.7':peephole,
}
