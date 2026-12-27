import {ensure,input,num,parseInts,range,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {signed,uniq} from './common'

function gcd(a:number,b:number):number {
  while(b)[a,b]=[b,a%b]
  return a
}
export function dependencePairs(a:number,b:number,c:number,d:number,n:number) {
  const divisor=gcd(a,c),possible=(d-b)%divisor===0
  const hits=possible?range(n).flatMap(i=>range(n).filter(j=>a*i+b===c*j+d).map(j=>({
    i,j,slot:a*i+b,kind:i<j?'RAW':i>j?'WAR':'同轮'
  }))):[]
  return {divisor,possible,hits}
}

const dependence:Demo={
  title:'一次读写会不会指向同一元素？',
  controls:[input('写下标 a i + b','4 2','输入 a、b，a 为 1 至 12，b 为 0 至 12。','write'),
    input('读下标 c j + d','6 0','输入 c、d，c 为 1 至 12，d 为 0 至 12。','read'),num('迭代次数',6,2,8)],
  presets:[{label:'有跨轮依赖',params:{write:'4 2',read:'6 0',n:'6'}},{label:'整除排除',params:{write:'4 1',read:'6 0',n:'6'}},
    {label:'解落在界外',params:{write:'5 0',read:'7 1',n:'3'}}],
  how:'同一个循环里每轮先读再写。i 标记写操作所在轮，j 标记读操作所在轮。行是 i，列是 j。数组足够大，除这里的读写外各轮互相独立。',
  build:({write,read,n})=>{
    const [a,b]=parseInts(write,2,2,12),[c,d]=parseInts(read,2,2,12)
    ensure(a>0&&c>0&&b>=0&&d>=0,'两个步长都须为 1 至 12，两个常数项都须为 0 至 12。')
    const size=+n
    const {divisor,possible,hits}=dependencePairs(a,b,c,d,size)
    const formula=`${a}i − ${c}j = ${d-b}`
    const frames=[step('列出整数等式',`若写入与读取指向同一单元，须满足 ${a}i + ${b} = ${c}j + ${d}，还要检查两端的循环界。`,
      trace([row('写入下标',range(size).map(i=>String(a*i+b))),row('读取下标',range(size).map(j=>String(c*j+d))),
        row('相等条件',formula,[0])],`0 ≤ i, j < ${size}`)),
      step(possible?'通过整除测试，仍需查界':'整除条件不成立',
        `gcd(${a}, ${c}) = ${divisor}，${d-b} ${possible?'是':'不是'}它的整数倍。`+
        (possible?'无界整数方程有解，有限迭代域里可能一个都没有。':'这两个下标在任何整数轮次都不可能相等。'),
        trace([row('方程',formula),row('公因数',String(divisor)),row('余数',String((d-b)%divisor),[0],possible?'teal':'amber')],'GCD 测试只负责排除无解情形'))]
    const labels=range(size*size).map(()=>'·')
    if(possible)for(let i=0;i<size;i++){
      const current=hits.find(h=>h.i===i)
      const sweep=range(size).map(j=>i*size+j)
      const active=current?[i*size+current.j]:sweep
      sweep.forEach(index=>labels[index]='–')
      if(current)labels[i*size+current.j]=current.kind==='同轮'?'同':current.kind==='RAW'?'真':'反'
      const note=current?`与第 ${current.j} 轮的读落在 A[${current.slot}]。`+
        (current.kind==='RAW'?'先写后读，存在跨轮真依赖。':current.kind==='WAR'?'先读后写，存在跨轮反依赖。':'读和写在同一轮，仍要保持轮内次序。'):
        '在给定 j 的范围内，没有读取这个元素的迭代。'
      frames.push(step(`第 ${i} 轮写 A[${a*i+b}]`,note,
        {kind:'matrix',w:size,h:size,active,visited:range((i+1)*size),labels:[...labels],
          title:'行 i · 列 j',caption:formula,footer:'真 = 先写后读 · 反 = 先读后写 · 同 = 同一轮'}))
    }
    const cross=hits.filter(h=>h.i!==h.j)
    frames.push(step(cross.length?'不能直接并行所有轮次':'未发现跨轮读写依赖',
      `共有 ${hits.length} 对相同下标，其中 ${cross.length} 对跨轮。写步长为正，各轮的写位置互不重合。`+
      (cross.length?'应保留这些相互依赖的迭代次序。':'仅就这些访问而言，保持每轮内部次序便可并行。'),
      trace([row('真依赖',hits.filter(h=>h.kind==='RAW').map(h=>`写${h.i} → 读${h.j}`)),
        row('反依赖',hits.filter(h=>h.kind==='WAR').map(h=>`读${h.j} → 写${h.i}`)),
        row('同一轮',hits.filter(h=>h.kind==='同轮').map(h=>String(h.i)))],'按原执行次序标出方向')))
    return frames
  }
}

const directions=['左上方','上方','左方']
const partitions=['i − j','i','j']
const mod=(x:number,n:number)=>(x%n+n)%n
export function partitionChains(n:number,cores:number,direction:string,mode:string) {
  const di=direction===directions[2]?0:1,dj=direction===directions[1]?0:1
  const a=mode==='j'?0:1,b=mode==='i'?0:mode==='j'?1:-1
  const owner=range(n*n).map(id=>mod(a*Math.floor(id/n)+b*(id%n),cores))
  const chains=range(n*n).filter(id=>Math.floor(id/n)<di||id%n<dj).map(id=>{
    const chain:number[]=[]
    for (let i=Math.floor(id/n),j=id%n;i<n&&j<n;i+=di,j+=dj) chain.push(i*n+j)
    return chain
  })
  const cross=chains.flatMap(path=>path.slice(1).filter((id,i)=>owner[id]!==owner[path[i]]))
  return {di,dj,delta:a*di+b*dj,owner,chains,cross}
}

const partition:Demo={
  title:'能把整条依赖链分给同一核吗？',
  controls:[select('点的前驱',directions,'direction'),select('分划函数',partitions),num('方阵边长',5,3,7),num('处理器数',3,2,4,'cores')],
  how:'每个点只读取指定方向上紧邻的前驱，边界值预先给定。把分划函数按处理器数取非负余数，逐条检查是否有依赖跨核。处理器内部依旧沿链顺序执行。',
  build:({direction,mode,n,cores})=>{
    const size=+n,p=+cores
    const {di,dj,delta,owner,chains,cross}=partitionChains(size,p,direction,mode)
    const labels=owner.map(i=>'P'+i)
    const caption=`所属处理器 = (${mode}) mod ${p} · 依赖距离 (${di}, ${dj})`
    const visited:number[]=[]
    const frames:Frame[]=chains.map((chain,i)=>{
      visited.push(...chain)
      const path=chain.map(id=>owner[id]),changes=path.filter((x,j)=>j>0&&x!==path[j-1]).length
      const note=chain.length===1?'边界处的孤立点没有内部前驱。':changes?
        `沿链出现 ${changes} 条跨核依赖，直接独立执行可能读到尚未生成的值。`:
        `整条链交给 P${path[0]}，只需在该处理器内维持原次序。`
      return step(`检查第 ${i+1} 条链`,`起点 (${Math.floor(chain[0]/size)}, ${chain[0]%size})。${note}`,
        {kind:'matrix',w:size,h:size,active:chain,visited:[...visited],labels,caption,
          title:'迭代点分配',footer:'沿依赖方向  '+path.map(x=>'P'+x).join(' → ')})
    })
    frames.push(step(cross.length?'此分划需要跨核协调':'可以按此分划无同步执行',
      `沿每条依赖，函数值改变 ${delta}，对 ${p} 取余后差为 ${mod(delta,p)}。`+
      (cross.length?`有 ${cross.length} 条边跨核，换一个分划函数再试。`:'每条边的两端都在同一核。这个结论以图中已经列出了全部依赖为前提。'),
      {kind:'matrix',w:size,h:size,active:cross,visited:range(size*size),labels,caption,
        title:'高亮跨核依赖的终点',footer:range(p).map(cpu=>`P${cpu} 拿到 ${owner.filter(x=>x===cpu).length} 点`).join(' · ')}))
    return frames
  }
}

const synchronizations=['直接继续','全局屏障','逐项等待']
export function producerConsumer(ready:number[],mode:string) {
  const n=ready.length
  const end=ready.map(()=>0)
  const events:{time:number;i:number;j:number;stale:boolean}[]=[]
  let waits=0
  for(let j=0;j<n;j++){
    let t=ready[j]
    for(let i=0;i<n;i++){
      const before=t
      if(mode==='全局屏障')t=Math.max(...ready,t)
      if(mode==='逐项等待')t=Math.max(ready[i],t)
      waits+=t-before
      events.push({time:t,i,j,stale:t<ready[i]})
      t++
    }
    end[j]=t
  }
  return {events,end,waits,total:Math.max(...end),stale:events.filter(e=>e.stale).length}
}

const barrier:Demo={
  title:'第二个循环什么时候可以开始？',
  controls:[select('同步方案',synchronizations),input('各处理器写完行的时刻','1 6 3 2','输入 2 至 6 个时刻，每个是 1 至 9 的整数。')],
  presets:[{label:'第一行最慢',params:{source:'7 1 2 2'}},{label:'尾行最慢',params:{source:'1 2 2 6'}},{label:'同时就绪',params:{source:'3 3 3 3'}}],
  how:'Pj 把整行 j 生成后，依次读取第 j 列并求和，每拍读取一个元素。各行在给定时刻整体可见。逐项等待通过就绪信号保护每次读取，暂不计信号开销。',
  build:({source,mode})=>{
    const ready=parseInts(source,2,6,9)
    ensure(ready.every(x=>x>=1),'写完时刻须为 1 至 9 的整数。')
    const n=ready.length
    const {events,total,stale,end}=producerConsumer(ready,mode)
    const cells=range(n*n),reads=range(n*n).map(()=>'·')
    const frames:Frame[]=[]
    for(let t=0;t<total;t++){
      const now=events.filter(e=>e.time===t),risk=now.filter(e=>e.stale)
      const active=now.map(e=>e.i*n+e.j)
      const visible=cells.filter(index=>ready[Math.floor(index/n)]<=t)
      const waiting=ready.filter((r,j)=>r<=t&&t<end[j]&&!now.some(e=>e.j===j)).length
      now.forEach(({i,j,stale})=>{reads[i*n+j]=stale?'早':'✓'})
      const note=risk.length?`${risk.map(e=>'P'+e.j).join('、')} 访问了尚未就绪的行，本轮结果没有保证。`:
        now.length?`本拍的 ${now.length} 次读取均已就绪，另有 ${waiting} 个处理器在等待。`:
        waiting?`${waiting} 个处理器已完成本地工作，仍在等待其他行。`:'各处理器正在生成自己的行。'
      frames.push(step(`时刻 ${t} · ${now.length} 次读取`,note,
        {kind:'matrix',w:n,h:n,active,visited:visible,labels:cells.map(x=>visible.includes(x)?'就绪':'·'),title:'生产者按行写入',
          second:{w:n,h:n,active,visited:cells.filter(x=>reads[x]!=='·'),labels:[...reads],title:'消费者按列读取'},
          caption:`${mode} · 行就绪时刻 ${ready.join(' / ')}`,footer:'高亮当前读取 · 早表示早于数据就绪时刻'}))
    }
    frames.push(step(stale?`有 ${stale} 次过早读取`:'所有读取都在数据就绪后',
      '完成得快还要看结果能否保证正确。屏障统一等待最慢的一行，逐项等待只在需要某一行时检查它是否可用。',
      table(['同步方式','过早读取','累计等待拍数','结束时刻'],synchronizations.map(m=>{
        const result=producerConsumer(ready,m)
        return [m,String(result.stale),String(result.waits),String(result.total)]
      }),synchronizations.indexOf(mode),'同样的生产时间，不同的同步粒度','逐项检查在实际机器上还会带来额外开销')))
    return frames
  }
}

export function wavefront(n:number,a:number,b:number) {
  const points=range(n*n).map(id=>{
    const i=Math.floor(id/n),j=id%n
    const preds=[...(i?[id-n]:[]),...(j?[id-1]:[])]
    return {id,time:a*i+b*j,preds}
  })
  const times=uniq(points.map(p=>p.time)).sort((x,y)=>x-y)
  const waves=times.map(t=>{
    const ids=points.filter(p=>p.time===t).map(p=>p.id)
    const violations=ids.flatMap(to=>points[to].preds.filter(from=>points[from].time>=t).map(from=>({from,to})))
    return {t,ids,violations}
  })
  return {points,waves,bad: waves.flatMap(w=>w.violations)}
}

const wave:Demo={
  title:'让一条波前扫过网格',
  controls:[input('时间系数 a 和 b','1 1','时刻 t = a i + b j。输入两个 −3 至 3 的整数。'),num('网格边长',5,2,7)],
  presets:[{label:'沿对角线',params:{source:'1 1'}},{label:'同一行并发',params:{source:'1 0'}},{label:'反向推进',params:{source:'1 -1'}}],
  how:'每个点耗时一拍，依赖正上方和正左方点的新值。外围值已就绪。同一时刻的点并行执行。负时刻可整体平移，不改变相对顺序。',
  build:({n,source})=>{
    const [a,b]=parseInts(source,2,2,3),size=+n
    const {points,waves,bad}=wavefront(size,a,b)
    const labels=points.map(p=>String(p.time))
    const caption=`t(i,j) = ${a}i ${signed(b)}j · 格内为执行时刻`
    const visited:number[]=[]
    const coord=(id:number)=>`(${Math.floor(id/size)}, ${id%size})`
    const frames:Frame[]=waves.map(({t,ids,violations})=>{
      const first=violations[0]
      const explanation=first?`${coord(first.to)} 依赖 ${coord(first.from)}，后者安排在时刻 ${points[first.from].time}，无法提前一拍完成。该层有 ${violations.length} 条违规依赖。`:
        ids.length>1?'这些点的直接前驱都安排在更早的层，层内可以同时发射。':'这个点不必等待同层或更晚的直接前驱。'
      visited.push(...ids)
      return step(`时刻 ${t} · ${ids.length} 个点`,explanation,
        {kind:'matrix',w:size,h:size,active:ids,visited:[...visited],labels,caption,
          title:'当前等时层',footer:`向下时间差 ${a} · 向右时间差 ${b} · 两者均须至少为 1`})
    })
    const span=waves.at(-1)!.t-waves[0].t+1
    const bound=2*size-1
    frames.push(step(bad.length?'当前时序违反依赖':'时间分划合法',
      bad.length?`共有 ${bad.length} 条边的终点没有晚于起点。可取 a = b = 1，让每条依赖都向前推进一拍。`:
        `假定有足够处理器，完成需 ${span} 拍，最长依赖链含 ${bound} 个点。${span===bound?'此时达到下界。':'加大时间差会在依赖之间留下空隙。'}`,
      {kind:'matrix',w:size,h:size,active:uniq(bad.map(v=>v.to)),visited:range(size*size),labels,caption,
        title:'高亮不满足约束的点',footer:`共 ${waves.length} 个非空层 · 最大层含 ${Math.max(...waves.map(w=>w.ids.length))} 个点`}))
    return frames
  }
}

const layouts=['分离循环','分块融合','滑动窗口']
export function contractionPlan(n:number,mode:string,tile:number) {
  // B[i] uses T[i] and T[i+1]. The last T in a block carries to the next.
  const block=mode==='分离循环'?n-1:mode==='滑动窗口'?1:Math.min(tile,n-1)
  const capacity=block+1
  const events:{write:boolean;i:number}[]=[{write:true,i:0}]
  for(let left=0;left<n-1;left+=block){
    const right=Math.min(n-1,left+block)
    for(let i=left+1;i<=right;i++)events.push({write:true,i})
    for(let i=left;i<right;i++)events.push({write:false,i})
  }
  const slots=range(capacity).map(()=>-1),out=range(n-1).map(()=>0)
  const value=(i:number)=>2*(i+1)
  const progress=events.map(({write,i})=>{
    const slot=i%capacity,neighbor=(i+1)%capacity
    if(write) {
      ensure(slots[slot]===-1,'临时槽位仍包含后续所需的值，无法覆盖。')
      slots[slot]=i
    } else {
      ensure(slots[slot]===i&&slots[neighbor]===i+1,'读取前必须先写好相邻的两个值。')
      out[i]=value(i)+value(i+1)
    }
    const picture={write,i,slots:[...slots],hot:write?[slot]:[slot,neighbor],outputs:[...out]}
    if (!write) {
      slots[slot]=-1
      if(i===n-2)slots[neighbor]=-1
    }
    return picture
  })
  return {capacity,progress,out}
}

const contraction:Demo={
  title:'把临时数组收缩成滚动窗口',
  controls:[select('生成与使用',layouts),num('输入长度',8,4,12),num('分块时每组输出数',3,2,5,'tile')],
  how:'A[i] = i+1，先产生 T[i] = 2A[i]，再求 B[i] = T[i] + T[i+1]。只有 T 的临时空间参与统计。分块时保留末项供下一块使用。',
  build:({mode,n,tile})=>{
    const size=+n
    const {capacity,progress,out}=contractionPlan(size,mode,+tile)
    const frames:Frame[]=progress.map(({i,write,slots,hot,outputs})=>step(
      write?`写入 T[${i}] = ${2*(i+1)}`:`生成 B[${i}] = ${out[i]}`,
      write?`T[${i}] 映射到槽 ${i%capacity}。此时该槽空闲，先前存放的临时值不会再被读取。`:
        `取相邻两项 ${2*(i+1)} 和 ${2*(i+2)} 相加。读完即可释放 T[${i}]，`+(i===size-2?'最后一项也可释放。':`保留 T[${i+1}] 供下一次求和。`),
      {kind:'memory',title:`${mode} · 临时槽 = i mod ${capacity}`,
        slots:slots.map((x,j)=>({label:x<0?'空':'T'+x,hot:hot.includes(j),tone:write?'blue':'teal'})),
        side:[row('当前值',slots.map(x=>x<0?'·':String((x+1)*2)),hot,write?'blue':'teal'),
          row('输出 B',outputs.map(x=>x?String(x):'·'),write?[]:[i],'teal')],
        footer:`临时区 ${capacity} 个元素 · 当前保留 ${slots.filter(x=>x>=0).length} 个（释放前）`}))
    frames.push(step('相同输出需要多少临时空间？',
      `本次用 ${capacity} 个临时槽，比分离循环减少 ${size-capacity} 个。每次求和都要同时拿到两个相邻值，滑动窗口可复用刚释放的槽。`,
      table(['方案','临时槽数','最终 B'],layouts.map(m=>{
        const result=contractionPlan(size,m,+tile)
        return [m,String(result.capacity),result.out.join(' ')]
      }),layouts.indexOf(mode),'核对每个位置的输出','假定临时数组不会被别名或其他代码观察到')))
    return frames
  }
}

const simd:Demo={
  title:'把标量循环装进向量通道',
  controls:[select('尾部处理',['掩码执行','标量收尾']),select('通道宽度',['2','4','8'],'width','4'),num('元素个数',11,3,24),num('预取提前向量数',1,0,3,'lead')],
  how:'逐个计算 B[i] = 2A[i] + 1，输入 A[i] = i+1。掩码模式要求硬件禁止无效通道访问内存。预取只展示候选位置，提前量 0 表示关闭。',
  build:({mode,width,n,lead})=>{
    const size=+n,w=+width
    const groups=mode==='掩码执行'?Math.ceil(size/w):Math.floor(size/w)
    const scalar=Math.max(0,size-groups*w)
    const frames:Frame[]=[]
    for(let i=0;i<size;) {
      const vector=i<groups*w, lanes=vector?w:1
      const ids=range(lanes).map(j=>i+j),valid=range(Math.min(size-i,lanes))
      const next=i+w*+lead
      const prefetch=vector&&+lead>0&&next<size?`候选预取 A[${next}]`:'无预取请求'
      const explanation=!vector?'剩余元素不足一个完整向量，改用一次标量操作。':
        valid.length===lanes?'所有通道都对应有效下标，可以并行执行相同运算。':
        `只有前 ${valid.length} 个通道有效，将其余通道的加载与写回同时屏蔽。`
      frames.push(step(`计算下标 ${i} 至 ${i+valid.length-1}`,explanation,
        trace([row('下标',ids.map(x=>x<size?String(x):'×')),row('有效位',ids.map(x=>x<size?'1':'0'),valid,'violet'),
          row('输入 A',ids.map(x=>x<size?String(x+1):'—'),valid),
          row('输出 B',ids.map(x=>x<size?String(2*(x+1)+1):'—'),valid,'teal')],
        vector?`SIMD · ${lanes} 个通道`:'标量尾部',prefetch)))
      i+=valid.length
    }
    const used=size-scalar
    frames.push(step('清点通道利用率',`发射 ${groups} 组向量运算，另有 ${scalar} 个元素由标量处理。计数没有包含预取、掩码生成和循环控制，不能直接当作加速比。`,
      trace([row('向量组',String(groups)),row('标量元素',String(scalar)),
        row('通道利用率',groups?`${(100*used/(groups*w)).toFixed(1)}%`:'未发射向量',[0],'teal')],
        '利用率只统计实际发射的向量','预取是否及时还要结合延迟与缓存容量判断')))
    return frames
  }
}

export const parallel:Record<string,Demo>={
  '11.6':dependence,'11.7':partition,'11.8':barrier,'11.9':wave,'11.10':contraction,'11.11':simd
}
