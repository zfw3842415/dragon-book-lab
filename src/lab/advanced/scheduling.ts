import {ensure, num, range, row, select, step, table, trace, type Demo, type Frame, type Values} from '../model'
import {arc,graph,point,uniq} from './common'

/** First fetch, in cycles from zero. Only the captions number cycles from one. */
export function pipelinePlan({n,width,mode}:Values) {
  const lanes=width==='单发射'?1:2
  const raw=mode==='连续读写', miss=mode==='预测失败'
  const starts=range(+n).map(i=>raw?3*i:Math.floor(i/lanes)+(miss && i>=2?2:0))
  const total=starts.at(-1)!+5, ideal=Math.ceil(+n/lanes)+4
  const phases=['IF 取指','ID 译码','EX 执行','MEM 访存','WB 写回']
  return {lanes,raw,miss,starts,total,ideal,phases}
}

const pipeline: Demo = {
  title:'把五级流水线逐拍展开',
  controls:[select('指令关系',['相互独立','连续读写','预测失败']),select('发射宽度',['单发射','双发射'],'width'),num('有效指令数',5,3,7)],
  intro:'增加发射宽度，总能把总周期数减半吗？',
  how:'各级耗时一拍，双发射时各级都有两条通路。连续读写不设旁路，同拍先写回后译码读数。第 2 条分支预测失败时在执行级末尾改向。',
  build:({n,width,mode})=>{
    const {lanes,raw,miss,starts,total,ideal,phases}=pipelinePlan({n,width,mode})
    const history:string[][]=[]
    const frames:Frame[]=[]
    for(let t=0;t<total;t++){
      const occupied=phases.map((_,s)=>starts.flatMap((start,i)=>start+s===t?['I'+(i+1)]:[]))
      history.push([String(t+1),...occupied.map(a=>a.join(' ')||'·')])
      const retired=starts.filter(x=>x+4<=t).length
      const note = t===total-1?`已用 ${total} 拍，理想情况 ${ideal} 拍。多出的 ${total-ideal} 拍来自对有效指令的发射限制。`:
        miss && t>starts[1] && t<=starts[1]+2?'分支尚未确定，错误路径上的指令不计入有效工作。等 I2 执行结束才从正确目标取指。':
        raw && !occupied[0].length && t<starts.at(-1)!?'下一条的 ID 必须等到前一条的 WB。把空拍排在取指前，避免译码时读到旧值。':
        occupied[0].length?`${occupied[0].join(' 和 ')} 进入流水线。不同指令可以同时占用不同的级。`:
        '已经取完全部有效指令，流水线中仍有指令需要完成后续各级。'
      frames.push(step(`第 ${t+1} 拍 · 已写回 ${retired} 条`,note,table(['拍',...phases],history.slice(-6),Math.min(5,t),
        width+' · '+mode,`理想周期 ⌈${n} / ${lanes}⌉ + 4 = ${ideal} · 只列有效指令`),String(t+1)))
    }
    return frames
  }
}

type Unit='访存'|'加法'|'乘法'
type Instruction={id:string; label:string; reads:string[]; writes:string; latency:number; unit:Unit}
type Dependency={from:number;to:number;gap:number;kind:'RAW'|'WAR'|'WAW'}

export function dependencies(block:Instruction[]) {
  const deps:Dependency[]=[]
  const producer=new Map<string,number>(), readers=new Map<string,number[]>()
  block.forEach(({reads,writes,latency},to)=>{
    for(const v of reads) {
      const from=producer.get(v)
      if(from!==undefined)deps.push({from,to,gap:block[from].latency,kind:'RAW'})
      readers.set(v,[...readers.get(v)??[],to])
    }
    const prior=producer.get(writes)
    if(prior!==undefined)deps.push({from:prior,to,gap:Math.max(1,block[prior].latency-latency+1),kind:'WAW'})
    for(const from of readers.get(writes)??[])if(from!==to)deps.push({from,to,gap:1,kind:'WAR'})
    producer.set(writes,to)
    readers.set(writes,[])
  })
  return deps
}

/** Start times are zero-based. Values become readable at start + latency. */
export function listSchedule(block:Instruction[],width:number,priority:boolean,onePerUnit:boolean) {
  const deps=dependencies(block)
  const starts=block.map(()=>-1)
  const height=block.map(i=>i.latency)
  for(let i=block.length-1;i>=0;i--){
    for (const d of deps.filter(d=>d.from===i)) height[i]=Math.max(height[i],height[d.to]+d.gap)
  }
  const ticks:{ready:number[];issued:number[];busy:number[];finished:number[]}[]=[]
  for(let t=0;t<64;t++) {
    const ready=range(block.length).filter(i=>starts[i]<0 && deps.every(d=>
      d.to!==i || starts[d.from]>=0 && starts[d.from]+d.gap<=t))
    if(priority) ready.sort((a,b)=>height[b]-height[a]||a-b)
    const issued:number[]=[]
    for (const i of ready) {
      if(issued.length>=width)break
      if(onePerUnit && issued.some(j=>block[j].unit===block[i].unit))continue
      starts[i]=t
      issued.push(i)
    }
    const busy=range(block.length).filter(i=>starts[i]>=0 && starts[i]+block[i].latency>t+1)
    const finished=range(block.length).filter(i=>starts[i]>=0 && starts[i]+block[i].latency===t+1)
    ticks.push({ready,issued,busy,finished})
    if(starts.every(x=>x>=0) && !busy.length) return {ticks,height,starts,deps}
  }
  throw new Error('当前约束下未能排完基本块，请调整延迟。')
}

export function registerBlock(rename:boolean,latency:number):Instruction[]{
  const second=rename?'R4':'R1'
  return [
    {id:'A',label:'R1 = LD a',reads:[],writes:'R1',latency,unit:'访存'},
    {id:'B',label:'R2 = R1+1',reads:['R1'],writes:'R2',latency:1,unit:'加法'},
    {id:'C',label:second+' = LD b',reads:[],writes:second,latency,unit:'访存'},
    {id:'D',label:'R3 = '+second+'+2',reads:[second],writes:'R3',latency:1,unit:'加法'},
    {id:'E',label:'Z = R2+R3',reads:['R2','R3'],writes:'Z',latency:1,unit:'加法'}
  ]
}

export function registerPlan({mode,width,delay}:Values) {
  const rename=mode==='换名到 R4'
  const block=registerBlock(rename,+delay)
  const plan=listSchedule(block,+width,false,false)
  const {ticks,starts,deps}=plan
  const span=starts.map((t,i)=>Math.max(t+block[i].latency-1,
    ...deps.filter(d=>d.kind==='RAW'&&d.from===i).map(d=>starts[d.to])))
  const activeAt=(t:number)=>block.filter((_,i)=>starts[i]<=t && span[i]>=t).map(b=>b.writes)
  const peak=Math.max(...ticks.map((_,t)=>activeAt(t).length))
  return {...plan,rename,block,span,activeAt,peak}
}

const register: Demo = {
  title:'一次换名能拆掉哪些依赖？',
  controls:[select('第二次加载',['复用 R1','换名到 R4']),num('加载延迟',3,2,5,'delay'),num('每拍最多发射',2,1,2,'width')],
  how:'两次加载读取独立位置。每个发射槽能执行任一指令，同拍不复用寄存器。目标寄存器从发射到最后一次读都计入占用，包括输出 Z。',
  intro:'改名释放并行机会，同时可能增加峰值寄存器需求。',
  build:values=>{
    const {rename,block,ticks,starts,deps,span,activeAt,peak}=registerPlan(values)
    const positions=[[16,21],[48,21],[16,77],[48,77],[84,49]]
    const frame=(t:number)=>graph(
      block.map((b,i)=>({...point(b.id,positions[i][0],positions[i][1],b.label),active:starts[i]===t,done:t>=0&&starts[i]<t})),
      deps.map(d=>({...arc(block[d.from].id,block[d.to].id,d.kind),active:t<0?d.kind!=='RAW':starts[d.to]===t,dashed:d.kind!=='RAW'})),
      t<0?'实线为真依赖，虚线为名字引起的约束':`第 ${t+1} 拍占用 ${activeAt(t).join('、')}`,
      t<0?'RAW 先写后读 · WAR 先读后写 · WAW 先写后写':`占用 ${activeAt(t).length} 个寄存器 · 峰值 ${peak} 个`)
    const frames=[step('先找出不能越过的边',rename?
      '把第二个加载目标换到 R4，并修改其使用者。两次加载之间的输出依赖和前一条加法对后一次加载的反依赖都消失了。':
      '第二次写 R1 既要排在第一次写之后，又要等 R2 的加法读过旧 R1。两条虚线都来自名字复用。',frame(-1))]
    ticks.forEach(({issued},t)=>{
      const tasks=issued.map(i=>block[i].label)
      frames.push(step(`第 ${t+1} 拍 · ${tasks.length?'发射 '+tasks.length+' 条':'等待结果'}`,tasks.length?
        `${tasks.join(' 与 ')}。已满足各自的先行条件，结果寄存器从本拍起保留。`:
        '没有就绪指令。发射槽空着，但尚未被最后一次读取的寄存器仍然占用空间。',frame(t)))
    })
    frames.push(step(`用 ${ticks.length} 拍完成，峰值 ${peak} 个`,
      '发射时分配结果寄存器，最后一次使用结束时释放。比较两种方案的区间重叠程度，再考虑机器是否有足够的寄存器。',
      table(['指令','目标','发射拍','最后占用拍'],block.map((b,i)=>[b.id,b.writes,String(starts[i]+1),String(span[i]+1)]),
        undefined,'每一行代表一个值的占用区间','采用保守的整拍占用模型')))
    return frames
  }
}

export function priorityBlock(load:number,mul:number):Instruction[] {
  return [
    {id:'A',label:'LD a',reads:[],writes:'a',latency:load,unit:'访存'},
    {id:'B',label:'a + 1',reads:['a'],writes:'b',latency:1,unit:'加法'},
    {id:'C',label:'LD c',reads:[],writes:'c',latency:load,unit:'访存'},
    {id:'D',label:'c × 3',reads:['c'],writes:'d',latency:mul,unit:'乘法'},
    {id:'E',label:'d × k',reads:['d'],writes:'e',latency:mul,unit:'乘法'},
    {id:'F',label:'b + e',reads:['b','e'],writes:'f',latency:1,unit:'加法'}
  ]
}

const list:Demo={
  title:'把关键路径排在前面',
  controls:[select('就绪队列',['关键路径优先','原序优先']),num('加载延迟',2,1,5,'load'),num('乘法延迟',3,1,5,'mul'),num('发射宽度',2,1,3,'width')],
  how:'访存、乘法、加法各一条完全流水化通路，每条通路每拍可接收一条指令。高度是从该指令开始、沿最长依赖链完成所需的拍数。',
  build:({mode,load,mul,width})=>{
    const block=priorityBlock(+load,+mul)
    const critical=mode==='关键路径优先'
    const {ticks,height,deps}=listSchedule(block,+width,critical,true)
    const other=listSchedule(block,+width,!critical,true)
    const positions=[[12,20],[44,20],[12,72],[36,72],[60,72],[86,45]]
    const labels=(ids:number[])=>ids.map(i=>block[i].id).join(' ')||'·'
    const frames=[step('两个加载争用同一条通路',
      `A 的高度为 ${height[0]}，C 的高度为 ${height[2]}。两者都就绪，却只能先发射一条。改变优先级，观察后面哪些拍会空闲。`,
      graph(block.map((b,i)=>({...point(b.id,positions[i][0],positions[i][1],b.id+'  '+b.label,'高度 '+height[i]),active:i===0||i===2})),
        deps.map(d=>arc(block[d.from].id,block[d.to].id,String(d.gap))),'边上标注最小发射间隔','同一优先级按原语句顺序处理'))]
    const rows:string[][]=[]
    ticks.forEach(({ready,issued,busy,finished},t)=>{
      rows.push([String(t+1),labels(ready),labels(issued),labels(busy),labels(finished)])
      const left=ready.filter(i=>!issued.includes(i))
      const note=issued.length?issued.map(i=>`${block[i].id} 占用${block[i].unit}通路`).join('，')+'。':
        '本拍没有满足所有延迟约束的待发射指令。'
      frames.push(step(`第 ${t+1} 拍 · ${issued.length?'发射 '+labels(issued):'空拍'}`,note+
        (left.length?`${labels(left)} 因发射宽度或通路冲突留在队列。`:'本拍末完成的结果最早从下一拍可用。'),
        table(['拍','拍初就绪','发射','尚在执行','拍末完成'],rows.slice(-6),Math.min(5,t),mode,`每拍最多发射 ${width} 条，每种通路各一条`)))
    })
    const costs=critical?[ticks.length,other.ticks.length]:[other.ticks.length,ticks.length]
    frames.push(step('对照两种就绪队列',`关键路径优先用 ${costs[0]} 拍，原序优先用 ${costs[1]} 拍。最长依赖链给出下界，资源冲突仍可能把完成时间推迟。`,
      trace([row('依赖下界',String(Math.max(...height))),row('关键路径',String(costs[0]),[0],'teal'),row('原序优先',String(costs[1]),[0])],
        '从第一次发射到最后一次完成','列表调度是启发式方法，不保证任意基本块都达到最短时间')))
    return frames
  }
}

export function motionPlan({mode,kind,hot}:Values) {
  const up=mode==='向上投机', ok=kind==='纯运算', costly=kind==='可能异常'
  const op=costly?'t = a / b':'t = a + b'
  const h=+hot,c=100-h
  const baseline=up?h:100, moved=up?0:c
  return {up,ok,costly,op,h,c,baseline,moved}
}

const globalMotion:Demo={
  title:'把一条指令移过分支',
  controls:[select('移动方向',['向上投机','向下补偿']),select('语义条件',['纯运算','可能异常','分支改值'],'kind'),num('每百次进入 H',85,1,99,'hot')],
  how:'分支判断会记录一次事件。向上时分支前有空槽，向下时 H 有空槽。空槽能容纳一拍运算。只统计该运算额外占用的拍数，忽略其他开销。',
  build:values=>{
    const {kind}=values
    const {up,ok,costly,op,h,c,baseline,moved}=motionPlan(values)
    const draw=(phase:number)=>{
      const after=ok&&phase>=2
      const top=up?after:!after, main=up?!after:after, copy=!up&&after
      return graph([
        {...point('S',12,47,top?op:'空槽','分支前'),active:phase===0?!up:phase===2&&up&&ok},
        {...point('B',37,47,kind==='分支改值'?'a += 1':'记录事件','判断条件'),active:phase===1,shape:'diamond' as const},
        {...point('H',64,20,main?op:'使用 t','H · 需结果'),active:phase===0?up:phase===2&&!up&&ok},
        {...point('C',64,76,copy?op:up?'绕过':'使用 t',up?'C · 无需求':'C · 需结果'),active:phase===2&&copy},
        point('X',91,47,'出口')
      ],[arc('S','B'),arc('B','H',h+'%'),arc('B','C',c+'%'),arc('H','X'),arc('C','X')].map(e=>({...e,active:phase>=2&&e.from==='B'})),
      after?'移动后的放置位置':'原来的放置位置',
      after?`每百次多占 ${moved} 拍`:`每百次多占 ${baseline} 拍`)
    }
    const reason=ok?'操作数在分支两侧相同，运算不会抛异常，临时量 t 也不会覆盖其他活跃值。':
      costly?'若 b 为零，移动可能改变异常与记录事件的顺序。投机计算还可能在绕行路径引入新的异常。':
      '分支判断会改变 a。跨过它将读到另一个定义，算出的值可能不同。'
    return [
      step('找到可填充的空槽',up?'只有 H 使用 t。把运算提前，有机会利用分支前空槽，但 C 也会执行它。':'H 和 C 都使用 t。将它下沉到 H 的空槽后，还须在 C 上补一份。',draw(0)),
      step('核对数据和控制依赖',reason,draw(1)),
      step(ok?up?'在分支前投机执行':'补齐另一条路径':'拒绝此次移动',ok?
        up?`运算执行次数由 ${h} 增至 100。新增的 ${c} 次位于不需要结果的路径上。`:
          `H 与 C 各保留一个静态副本，每次只执行其中一份。C 上的 ${c} 次运算仍需额外占拍。`:
        '即使频率显示某条路径很少进入，也不能以此为由改变程序语义。保留原位置。',draw(2)),
      step('用执行频率估计收益',`每百次通过分支，预计可省 ${ok?baseline-moved:0} 拍。`+(ok?'真的机器还会受到寄存器压力、缓存与分支预测的影响。':'语义约束优先于代价估计。'),
        trace([row('H / C',[String(h),String(c)]),row('原额外拍数',String(baseline)),row('实际方案',String(ok?moved:baseline),[0],ok?'teal':'amber')],
          '仅计算调度前后的增量代价',ok?'空槽不增加路径长度':'未移动'))
    ]
  }
}

export function moduloPlan(n:number,mul:number,add:number,carry:boolean) {
  const resources=2, recurrence=carry?add:1
  const ii=Math.max(resources,recurrence)
  // A single memory port serves both LD and ST. Leave residue zero to every LD.
  const earliest=2+mul+add
  const store=earliest+(earliest%ii===0?1:0)
  const offsets=[0,2,2+mul,store]
  const starts=range(n).map(i=>offsets.map(a=>a+ii*i))
  const total=starts.at(-1)![3]+1
  return {resources,recurrence,ii,earliest,offsets,starts,total}
}

const software:Demo={
  title:'交错发射不同轮次的指令',
  intro:'一轮还没有写回，下一轮能不能先开始？',
  controls:[select('加法输入',['上轮的和','独立常量']),num('迭代次数',5,2,7),
    num('乘法延迟',2,1,4,'mul'),num('加法延迟',3,1,4,'add')],
  presets:[{label:'访存冲突',params:{mode:'独立常量',mul:'2',add:'2',n:'5'}},{label:'长递推链',params:{mode:'上轮的和',mul:'3',add:'4',n:'5'}}],
  how:'各迭代读取 A[i]，乘以 k，做一次加法，再写到独立的 B[i]。访存、乘法、加法各有一条流水线，加载延迟 2 拍，存储耗时 1 拍。不同轮的值有独立寄存器。',
  build:({n,mode,mul,add})=>{
    const carry=mode==='上轮的和'
    const {resources,recurrence,ii,earliest,offsets,starts,total}=moduloPlan(+n,+mul,+add,carry)
    const names=['LD','MUL','ADD','ST']
    const frames=[
      step('先求启动间隔下界',`每轮需要两次访存，一条访存通路要求 II ≥ 2。`+
        (carry?`相邻两轮的加法之间有真依赖，II 还要至少 ${add} 拍。`:'各轮的加法互不依赖，没有额外递推限制。'),
        trace([row('资源下界',String(resources)),row('递推限制',carry?String(recurrence):'无'),row('尝试 II',String(ii),[0],'teal')],
          'II 表示相邻两轮开始时间之差','每拍允许各通路分别发射一条指令')),
      step('检查模预约表',earliest===offsets[3]?
        '加载与存储对 II 取余后占据不同槽位，可以按数据就绪时间发射。':
        `存储最早位于偏移 ${earliest}，恰好与后续加载共用槽 0。把存储推迟一拍，两者就能错开。`,
        table(['操作','通路','轮内偏移','模 II 的槽'],offsets.map((x,i)=>[names[i],['访存','乘法','加法','访存'][i],String(x),String(x%ii)]),3,
          '第 i 轮从 i × II 开始，i 从 0 计数','余数相同但通路不同的操作可以同拍发射'))
    ]
    const rows:string[][]=[]
    for(let t=0;t<total;t++){
      const slots=['·','·','·']
      const active:number[]=[]
      starts.forEach((times,i)=>times.forEach((start,j)=>{
        if(start!==t)return
        const unit=j===3?0:j
        ensure(slots[unit]==='·','本拍通路发生冲突，请调整延迟。')
        slots[unit]=`${names[j]}${i}`
        active.push(i)
      }))
      rows.push([String(t),...slots])
      const phase=t>=starts.at(-1)![0]+ii?'排空':t<Math.floor(offsets[3]/ii)*ii?'填充':'稳态'
      const issued=slots.filter(x=>x!=='·')
      const explanation=issued.length?
        `${issued.join('、')} 同拍发射，来自 ${uniq(active).length} 轮。`+
        (issued.some(x=>x.startsWith('ADD')&&x!=='ADD0')&&carry?'本轮加法还要等上轮的和就绪。':'下标表示迭代号。'):
        '这一拍没有新操作发射。较早启动的操作仍可能在执行。'
      frames.push(step(`时刻 ${t} · ${phase}`,explanation,table(['时刻','访存','乘法','加法'],rows.slice(-6),Math.min(t,5),
        `启动间隔 II = ${ii} · ${mode}`,`已经启动 ${starts.filter(r=>r[0]<=t).length} 轮，写回 ${starts.filter(r=>r[3]<=t).length} 轮`),String(t)))
    }
    const serial=(earliest+1)*+n
    frames.push(step(`完成 ${n} 轮，共 ${total} 拍`,
      `逐轮独立做完需要 ${serial} 拍。交错后总时间为首轮的 ${offsets[3]+1} 拍加 ${+n-1} 个启动间隔。短循环中填充和排空占比更大。`,
      table(['迭代',...names],starts.map((times,i)=>[String(i),...times.map(String)]),undefined,
        '各操作发射时刻',`${offsets[3]+1} + ${+n-1} × ${ii} = ${total}`)))
    return frames
  }
}

export const scheduling:Record<string,Demo>={
  '10.1':pipeline,'10.2':register,'10.3':list,'10.4':globalMotion,'10.5':software
}
