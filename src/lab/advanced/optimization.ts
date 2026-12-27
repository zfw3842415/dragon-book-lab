import {ensure, input, num, parseInts, range, row, select, step, table, trace, type Demo, type Figure, type Frame} from '../model'
import {arc, atom, difference, graph, intersect, point, program, sameSet, set, signed, union, uniq} from './common'

type Assignment = {dest:string; args:string[]; op:string}
const write = (a:Assignment) => a.dest+' = '+a.args.join(' '+a.op+' ')

// Keep the original figures usable without the interactive renderer. Each frame
// carries its mathematical state, including the operands *before* a transfer.
export type OptimizationView =
  | {id:'9.1'; block:ReturnType<typeof numberBlock>; seen:number; back:number; focus?:number; final?:boolean}
  | {id:'9.2'; live:boolean; available:boolean; round:number; phase:'start'|'step'|'fixed'; focus:number; before:string[];
      blocks:{name:string; statement:string; input:string[]; output:string[]; gen:string[]; kill:string[]; sources:number[]; meet:string[]; value:string[]}[]}
  | {id:'9.3'; must:boolean; tiers:string[][]; paths:string[]; acc:string; prior:string; other:string}
  | {id:'9.4'; k:number; mode:string; x:number; y:number; u:number; v:number; p:number; q:number; mx:string; my:string; before:string; after:string}
  | {id:'9.5'; phase:number; a:number; b:number; c:number; both:boolean; kills:boolean; split:boolean; old:number; cost:number}
  | {id:'9.6'; names:string[]; edges:[string,string][]; sets:string[][]; updates:string[]; members:string[]; back?:[string,string]; phase:'start'|'round'|'loop'|'irreducible'}
  | {id:'9.7'; ids:string[]; incoming:string[]; gen:string[]; kill:string[]; count:number; mode:string;
      exit?:{start:string[]; x:string[]; after:string[]; next:string[]; stop:boolean}}
  | {id:'9.8'; a:number; b:number; init:number; d:number; first:number; delta:number; n:number; formula:string; k:number}

const withView=<T extends Figure>(fig:T, optimizationView:OptimizationView)=>({...fig,optimizationView})

export function numberBlock(source:string) {
  const lines = source.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  ensure(lines.length > 0 && lines.length <= 8, '请输入 1 至 8 条赋值，每行一条。')
  const input = lines.map((line,i):Assignment=>{
    const m = /^([a-z])\s*=\s*([a-z]|\d{1,2})(?:\s*([+*-])\s*([a-z]|\d{1,2}))?$/.exec(line)
    ensure(m, `第 ${i+1} 行有误。请使用单个小写字母或 0 至 99 的整数，形如 t = a + b 或 x = t。`)
    const term = (s:string) => /\d/.test(s) ? String(+s) : s
    return {dest:m[1],args:m[3] ? [term(m[2]),term(m[4])] : [term(m[2])],op:m[3] || ''}
  })
  let next = 0
  const names = new Map<string,number>()
  const values = new Map<string,number>()
  function read(name:string) {
    if (!names.has(name)) names.set(name,++next)
    return names.get(name)!
  }
  function repr(id:number) {
    const candidates = [...names.entries()].filter(([,n])=>n===id).map(([k])=>k)
    return candidates.find(x=>/\d/.test(x)) ?? candidates[0]
  }
  const numbered = input.map(({dest,args,op})=>{
    const ids = args.map(read)
    const terms = ids.map(id=>repr(id)!)
    // For integer + and *, exchange of the two inputs is valid.
    const ordered = op === '-' ? ids : [...ids].sort((a,b)=>a-b)
    const key = ordered.map(v=>'v'+v).join(op)
    if (op && !values.has(key)) values.set(key,++next)
    const value = op ? values.get(key)! : ids[0]
    const old = repr(value)
    // A value number alone cannot replace a computation. A name must still hold it.
    const changed = old ? {dest,args:[old],op:''} : {dest,args:terms,op}
    names.set(dest,value)
    return {changed,value,key,old}
  })
  const output = input.at(-1)!.dest
  const live = new Set([output])
  const keep = input.map(()=>false)
  const needs = input.map(()=>[] as string[])
  for (let i=input.length-1;i>=0;i--) {
    const {dest,args,op} = numbered[i].changed
    if (live.has(dest) && (op || dest!==args[0])) {
      keep[i]=true
      live.delete(dest)
      args.filter(x=>/^[a-z]$/.test(x)).forEach(x=>live.add(x))
    }
    needs[i]=[...live].sort()
  }
  return {input,numbered,keep,needs,output}
}

const redundancy: Demo = {
  title:'把重复的算式换成已有的值',
  intro:'两个算式看起来相同，第一次的结果还保存在某个名字里吗？',
  controls:[program('基本块','p = a + b\nq = b + a\nt = q\nu = b * 3\nz = t + p',
    '每行一次赋值，最多 8 行。用单个小写字母、0 至 99 的整数及 +、-、*。最后一行的左侧变量是唯一输出。')],
  presets:[
    {label:'交换加数',params:{source:'p = a + b\nq = b + a\nt = q\nu = b * 3\nz = t + p'}},
    {label:'覆盖旧值',params:{source:'p = a + b\np = b + 1\nq = a + b\nz = p + q'}},
    {label:'保留副本',params:{source:'p = a + b\nr = p\np = b + 1\nq = a + b\nz = p + q'}}
  ],
  how:'编辑基本块，逐行观察值编号，再反向追踪仍需保留的定义。这里只算无副作用、不会抛异常的整数运算。',
  build:({source})=>{
    const block=numberBlock(source)
    const {input,numbered,keep,needs,output}=block
    const frames:Frame[]=[]
    const figure=(seen:number,back:number,focus?:number)=>withView(table(
      ['原语句','值编号','改写后','去留'],input.map((a,i)=>[
        write(a),i<seen?'v'+numbered[i].value:'—',i<seen?write(numbered[i].changed):'—',
        i>=back ? keep[i]?'保留':'删除' : '待查'
      ]), focus,'只观察出口变量 '+output,back<input.length?`本行入口仍需 ${set(needs[back])}`:'先按操作数的当前值查表'),
      {id:'9.1',block,seen,back,focus})
    frames.push(step('给输入和计算结果编号','同一个值可以有多个名字。覆盖某个名字后，只有其他副本还在，才可以继续引用原来的值。',figure(0,input.length)))
    numbered.forEach(({changed,value,key,old},i)=>{
      const reused = input[i].op && old
      frames.push(step(reused?'复用 '+old:'登记 v'+value,
        `${key} 对应 v${value}。`+(reused?`${old} 仍保存这个值，这次运算可改成复制。`:
          !input[i].op?'复制保留右侧的值编号。':`没有可直接使用的结果，执行 ${write(changed)}。`),figure(i+1,input.length,i)))
    })
    for (let i=input.length-1;i>=0;i--) {
      const a=numbered[i].changed
      frames.push(step((keep[i]?'保留 ':'删去 ')+write(a),keep[i]?
        `后面还需要 ${a.dest}。反向越过赋值时移去左侧定义，加入右侧读到的变量。`:
        a.dest===a.args[0] && !a.op?'把一个名字复制给自己不会改变状态。':'下游不再读取这次赋值产生的值，右侧也没有可观察的副作用。',
        figure(input.length,i,i)))
    }
    const out=numbered.filter((_,i)=>keep[i]).map(x=>x.changed)
    const operations=(xs:Assignment[])=>xs.filter(x=>x.op).length
    frames.push(step('核对出口的值',`算术运算从 ${operations(input)} 次减至 ${operations(out)} 次。这里只统计运算，目标机器上的总代价还取决于复制和寄存器分配。`,
      withView(trace([row('原语句',input.map(write)),row('保留',out.map(write),range(out.length),'teal'),row('输出',output,[0])],
        '保持出口语义',out.length?'按原先的相对次序执行保留语句':'直接沿用入口的值'),
        {id:'9.1',block,seen:input.length,back:0,final:true})))
    return frames
  }
}

const dataflow:Demo = {
  title:'沿着回边迭代到不动点',
  controls:[select('分析',['到达定值','活跃变量','可用表达式']),select('循环体',['a = y','x = y','t = y'],'body')],
  intro:'同一张流图，为什么有的事实要取并集，有的要取交集？',
  how:'B 判断是否继续，分支条件独立于图中变量。改变 C 的左值，再看哪条事实会从回边返回。出口只读取 z。',
  build:({mode,body})=>{
    const live=mode==='活跃变量', available=mode==='可用表达式'
    const lhs=body[0], names=['A','B','C','D']
    const source=['x = a+b','y = x+b',body,'z = a+b']
    const left=['x','y',lhs,'z'], uses=[['a','b'],['x','b'],['y'],['a','b']]
    const expr=['a+b','x+b']
    const pred=[[],[0,2],[1],[1]], succ=[[1],[2,3],[1],[]]
    const gen = live ? uses : available ? [[expr[0]],[expr[1]],[],[expr[0]]] : names.map(x=>[x])
    const kill=left.map((x,i)=>live?[x]:available?expr.filter(e=>e.includes(x)):names.filter((_,j)=>i!==j && left[j]===x))
    const ins=names.map<string[]>(()=>available?[...expr]:[])
    const outs=names.map<string[]>(()=>available?[...expr]:[])
    if(live) outs[3]=['z']
    else ins[0]=[]
    const order=live?[3,2,1,0]:[0,1,2,3]
    const equation=live?'IN = USE ∪ (OUT − DEF)':'OUT = GEN ∪ (IN − KILL)'
    const caption = live?'逆向取后继入口的并集':available?'正向取前驱出口的交集':'正向取前驱出口的并集'
    function transfer(i:number) {
      const sources=live?succ[i]:pred[i]
      const incoming=sources.map(j=>live?ins[j]:outs[j])
      const meet=incoming.length?incoming.reduce(available?intersect:union):live?['z']:[]
      const value=union(gen[i],difference(meet,kill[i]))
      return {sources,meet,value}
    }
    const view=(fig:Figure,phase:'start'|'step'|'fixed',round=0,focus=order[0],before:string[]=[])=>withView(fig,{
      id:'9.2',live,available,phase,round,focus,before,blocks:names.map((name,i)=>({
        name,statement:source[i],input:ins[i],output:outs[i],gen:gen[i],kill:kill[i],...transfer(i)
      }))
    })
    const frames=[step('先确定边界条件',live?'出口要读 z。只要一条后继路径仍会读取当前值，它就在此处活跃。':
      available?'入口没有可用表达式。其他块先假定全集，每轮剔除无法在所有路径上保证的表达式。':
      '字母代表块内的赋值。入口没有来自图内的定义，任一路径能带来的定义都应保留。',
      view(graph([point('A',10,40,'A',source[0]),point('B',41,31,'B',source[1]),point('C',60,79,'C',source[2]),point('D',86,31,'D',source[3])],
        [arc('A','B'),arc('B','C','继续',-48),arc('C','B','回边',-45),arc('B','D','退出')],
        caption, equation),'start'))]
    const snapshot=(focus?:number)=>table(['块','赋值','IN','OUT'],names.map((n,i)=>[n,source[i],set(ins[i]),set(outs[i])]),focus,caption,equation)
    for(let round=1;round<=10;round++) {
      let changed=false
      for (const i of order) {
        const {meet,value}=transfer(i)
        const before=live?ins[i]:outs[i]
        if (!sameSet(before,value)) changed=true
        ins[i]=live?value:meet
        outs[i]=live?meet:value
        frames.push(step(`第 ${round} 轮 · 块 ${names[i]}`,
          `${live?'OUT':'IN'} 为 ${set(meet)}。移去 ${set(kill[i])}，再加入 ${set(gen[i])}，${live?'IN':'OUT'} ${sameSet(before,value)?'保持 '+set(value):'从 '+set(before)+' 变为 '+set(value)}。`,
          view(snapshot(i),'step',round,i,before),names[i]))
      }
      if (!changed) {
        const result=live?`进入循环头之前，活跃变量为 ${set(ins[1])}。`:
          available?`a+b 在 D 的入口${ins[3].includes('a+b')?'可用，可以考虑复用。':'并非必然可用，不能直接删除。'}`:
          `到达 D 的图内定义为 ${set(ins[3])}。`
        frames.push(step('整轮没有变化',result+'再次应用所有方程，答案保持不变。',view(snapshot(),'fixed',round,1)))
        return frames
      }
    }
    throw new Error('迭代超过演示上限，请重选循环体。')
  }
}

const lattice:Demo = {
  title:'在八个集合之间寻找交汇点',
  controls:[select('事实含义',['必然成立','可能成立']),input('各路径的集合','ab bc ac','用 a、b、c 表示三个事实，空集写 -，用空格隔开 2 至 6 条路径。')],
  how:'从框架的顶元素出发，逐条合并前驱事实。箭头从较高元素指向紧邻的较低元素，集合用连写的字母表示。',
  presets:[{label:'重复路径',params:{source:'ab ab b'}},{label:'含空集',params:{source:'c - a'}}],
  build:({source,mode})=>{
    const must=mode==='必然成立', paths=source.split(/[\s,，]+/)
    ensure(paths.length>=2 && paths.length<=6 && paths.every(s=>/^([abc]{1,3}|-)$/.test(s)),
      '请用空格隔开 2 至 6 组 a、b、c，空集写 -。')
    const key=(v:string[])=>v.join('')||'∅'
    const facts=paths.map(s=>uniq([...s].filter(x=>x!=='-')).sort())
    const tiers=[['abc'],['ab','ac','bc'],['a','b','c'],['∅']]
    if(!must) tiers.reverse()
    const nodes=tiers.flatMap((tier,i)=>tier.map((s,j)=>point(s,10+i*80/3,tier.length===1?50:16+34*j)))
    const edges=tiers.slice(1).flatMap((tier,i)=>tiers[i].flatMap(a=>tier.filter(b=>
      a==='∅'||b==='∅'||[...(must?b:a)].every(x=>(must?a:b).includes(x))).map(b=>arc(a,b))))
    let acc=must?['a','b','c']:[]
    const seen:string[]=[]
    const display=(other:string,formula:string)=>withView({...graph(
      nodes.map(n=>({...n,active:n.id===key(acc),done:seen.includes(n.id),tone:n.id===other && n.id!==key(acc)?'amber' as const:undefined})),
      edges.map(e=>({...e,active:e.to===key(acc) && (e.from===other||e.from===seen.at(-1))})),
      must?'按包含关系排序，交汇取交集':'按逆包含关系排序，交汇取并集',formula),source:facts.map(key),cursor:seen.length?[seen.length-1]:[]},
      {id:'9.3',must,tiers,paths:facts.map(key),acc:key(acc),prior:other?seen.at(-1)!:key(acc),other})
    const frames=[step('从顶元素开始',must?'全集是交集运算的单位元，遇到第一条路径时只留下它保证的事实。':'空集是并集运算的单位元，加入一条路径只会增加可能成立的事实。',display('','顶元素 '+key(acc)))]
    facts.forEach((path,i)=>{
      const prev=key(acc)
      seen.push(prev)
      acc=(must?intersect:union)(acc,path)
      const f=`${prev} ${must?'∩':'∪'} ${key(path)} = ${key(acc)}`
      frames.push(step(`合并第 ${i+1} 条路径`,f+'。'+(prev===key(acc)?'结果停在原处。重复合并同一事实不会改变结果。':
        '结果是这两个元素在当前偏序下的最大下界，沿箭头可从两者到达。'),display(key(path),f)))
    })
    frames.push(step('换一个顺序试试',`最终得到 ${set(acc)}。交汇运算满足交换律、结合律和幂等律。重排这些路径或复制其中一条，最终结果不变。`,display('','有限高度限制了严格下降的次数')))
    return frames
  }
}

const propagation:Demo={
  title:'先计算再合并，会多知道什么？',
  intro:'让两条路径带着不同的 x、y 会合。比较逐个变量交汇和逐条路径求值所保留的信息。',
  controls:[select('表达式',['x + y','x − y','x × y']),input('上支的 x 和 y','2 5','两个整数，绝对值不超过 99。','up'),input('下支的 x 和 y','3 4','两个整数，绝对值不超过 99。','down')],
  presets:[{label:'和相等',params:{mode:'x + y',up:'2 5',down:'3 4'}},{label:'乘积相等',params:{mode:'x × y',up:'3 4',down:'2 6'}},{label:'两支相同',params:{mode:'x − y',up:'7 2',down:'7 2'}}],
  how:'两条路径都可达。NAC 表示此分析不能断定唯一常量，UNDEF 是尚未收到定义时的初值。',
  build:({mode,up,down})=>{
    const [x,y]=parseInts(up,2,2,99), [u,v]=parseInts(down,2,2,99)
    const evalPair=(a:number,b:number)=>mode==='x + y'?a+b:mode==='x − y'?a-b:a*b
    const meet=(a:number,b:number)=>a===b?String(a):'NAC'
    const mx=meet(x,u),my=meet(y,v), p=evalPair(x,y),q=evalPair(u,v)
    const after=[mx,my].includes('NAC')?'NAC':String(p), before=meet(p,q)
    const plan=(k:number)=>withView(graph([
      point('S',9,47,'分支'),point('A',31,21,`${x}, ${y}`,k>2?'z = '+p:'x, y'),
      point('B',31,74,`${u}, ${v}`,k>2?'z = '+q:'x, y'),
      point('M',60,47,k>2?'交汇 z':k?mx+', '+my:'UNDEF','交汇点'),
      point('Z',87,47,k<2?'z = ?':'z = '+(k>2?before:after),mode)
    ].map(n=>({...n,active:[['A','B'],['M'],['Z'],['A','B'],['M','Z']][k].includes(n.id)})),
      [arc('S','A'),arc('S','B'),arc('A','M'),arc('B','M'),arc('M','Z')].map(e=>({...e,active:
        k===1?e.to==='M':k===2?e.to==='Z':k===4?e.from!=='S':e.from==='S'})),
      k<3?'先合并各变量，再计算表达式':'先在各路径求值，再合并结果',
      k<3?`z = ${mode}`:`${p} ⊓ ${q} = ${before}`),
      {id:'9.4',k,mode,x,y,u,v,p,q,mx,my,before,after})
    return [
      step('读入两组定义','跟踪 x、y 各自可能取得的常量，两条路径都参与交汇。',plan(0)),
      step('逐个变量交汇',`x 得到 ${mx}，y 得到 ${my}。路径给出的常量相同时保留该常量，不同时记为 NAC。`,plan(1)),
      step('对合并状态求值',`z 得到 ${after}。本例采用基本常量传播规则，任一操作数是 NAC 时，二元表达式也返回 NAC。`,plan(2)),
      step('保留路径中的配对',`在交汇前分别代入两组值，上支为 ${p}，下支为 ${q}。这里仍然知道哪个 x 与哪个 y 一起出现。`,plan(3)),
      step(before===after?'两种求法一致':'出现不可分配的反例',before===after?
        `两种顺序都得到 ${before}。尝试让 x 与 y 各自不同，表达式的值却相等。`:
        `逐路径计算能确定 z = ${before}。先交汇会丢失 x、y 的相关性，常量传播只得到 NAC。这个例子说明传递函数未必满足分配律。`,plan(4))
    ]
  }
}

const partial:Demo={
  title:'把计算挪到真正需要的边上',
  controls:[select('左支状态',['值仍有效','改写 a','两支已算']),input('三条路径的次数','60 25 15','依次是 A→J、B→J、B→出口，分别为 0 至 999 的整数。')],
  how:'每次计算 a+b 记一次代价，假定为纯整数加法。A 的第一次求值另有用途。即使一条路径的观测次数为零，也要保证它的语义。',
  build:({mode,source})=>{
    const [a,b,c]=parseInts(source,3,3,999)
    ensure(a>=0&&b>=0&&c>=0&&a+b+c>0,'三条路径的次数都须非负，并且至少一条路径经过一次。')
    const both=mode==='两支已算', kills=mode==='改写 a', split=!kills&&!both
    const base=a+(both?b+c:0)
    const old=base+a+b, cost=kills?old:base+(split?b:0)
    const picture=(phase:number)=> {
      const insert=phase>=2&&split, replace=phase>=3 && !kills
      const nodes=[point('S',8,48,'入口'),point('A',32,20,'t = a+b',kills?'随后改写 a':'另有用途'),
        point('B',32,77,both?'t = a+b':'分支',both?'另有用途':'可绕过 J'),
        point('J',70,20,replace?'z = t':'z = a+b','交汇点 J'),point('X',91,77,'出口')]
      if(insert) nodes.push(point('K',54,52,'t = a+b','新块 K'))
      const edges=[arc('S','A','A'),arc('S','B','B'),arc('A','J',String(a)),arc('B','X',String(c)),arc('J','X'),
        ...(insert?[arc('B','K',String(b)),arc('K','J')]:[arc('B','J',String(b))])]
      return withView(graph(nodes.map(n=>({...n,active:[['J'],['A','B'],insert?['K']:['A','B'],['J']][phase].includes(n.id)})),
        edges.map(e=>({...e,active:phase===2?(insert?e.to==='K'||e.from==='K':e.to==='J'):e.to==='J' && phase!==1})),
        '边上标注路径次数',phase===3?`加法总次数  ${old} → ${cost}`:'只考察表达式 a+b'),
        {id:'9.5',phase,a,b,c,both,kills,split,old,cost})
    }
    return [
      step('盘点原有计算',`来自 A 的路径经过 ${a} 次，来自 B 的路径有 ${b} 次进入 J、${c} 次绕过 J。原程序共做 ${old} 次加法。`,picture(0)),
      step('检查入口可用性',kills?'A 改写了 a，t 保存的是旧和。B 也没有现成结果，两条来路都需要新值。':
        both?'A、B 都有有效的 t。所有到达 J 的路径都已计算该表达式。':
        'A 已有可用的和，B 没有。直接在 J 读取 t 会让来自 B 的路径使用未定义的值。',picture(1)),
      step(split?'拆开关键边 B → J':kills?'保留原来的求值点':'沿两条入边复用',split?
        `B 有两个后继，J 有两个前驱。在 B 的末尾求值会让绕行路径多做 ${c} 次加法。插入 K 后只在走向 J 时补算。`:
        kills?'没有一条来路能省去计算。单纯在两条入边都补算不会减少执行次数。':'两个分支的 t 在到达 J 时都正确，不必额外插入计算。',picture(2)),
      step(kills?'旧值不能代替新值':'在 J 使用已有结果',`本次可省 ${old-cost} 次加法。`+(kills?'保留 z = a+b 才能取得改写后的值。':'每条到达 J 的路径都提供当前的 a+b，绕过 J 的路径没有新增计算。'),picture(3))
    ]
  }
}

const loops:Demo={
  title:'支配集合如何圈出自然循环',
  controls:[select('流图',['嵌套循环','单层循环','双入口环'])],
  how:'从入口 E 出发。先求每个结点的支配集合，再逐边检查终点是否支配起点。选择双入口环，观察有环却找不到回边的情形。',
  build:({mode})=>{
    const single=mode==='单层循环', extra=mode==='双入口环'
    const nodes=[point('E',8,45),point('H',29,45),point('I',52,45),point('B',82,45),point('L',61,82),point('X',24,82)]
    const edges=[arc('E','H'),arc('H','X'),arc('H','I'),arc('I','B',undefined,single?0:-24),
      arc('I','L'),arc('L','H',undefined,-36),single?arc('B','L'):arc('B','I',undefined,-32)]
    if(extra) edges.push(arc('E','B',undefined,-151))
    const names=nodes.map(n=>n.id)
    const pred=(v:string)=>edges.filter(e=>e.to===v).map(e=>e.from)
    const dom=new Map(names.map(n=>[n,n==='E'?['E']:[...names].sort()]))
    const view=(fig:Figure,phase:'start'|'round'|'loop'|'irreducible',updates:string[]=[],members:string[]=[],back?:[string,string])=>
      withView(fig,{id:'9.6',names,phase,updates,members,back,edges:edges.map(e=>[e.from,e.to]),sets:names.map(n=>dom.get(n)!)})
    const frames=[step('从所有可能的支配者开始','若从入口到 v 的每条路径都经过 d，d 就支配 v。入口只被自己支配，其余结点暂取全集。',
      view(graph(nodes.map(n=>({...n,active:n.id==='E'})),edges,'E 为入口，X 为出口','Dom(v) = {v} ∪ ⋂ Dom(前驱)'),'start'))]
    for(let k=1;k<=names.length;k++) {
      const updates:string[]=[]
      for (const n of names.slice(1)) {
        const incoming=pred(n).map(p=>dom.get(p)!)
        const ds=union([n],incoming.reduce(intersect))
        if(!sameSet(dom.get(n)!,ds)) updates.push(n)
        dom.set(n,ds)
      }
      frames.push(step(`支配方程 · 第 ${k} 轮`,updates.length?
        `依次更新各结点。${updates.join('、')} 的集合缩小，某些候选者可以由其他路径绕过。`:'所有集合都已稳定。接下来查找边尾的支配集合中含有边头的边。',
        view(table(['结点','直接前驱','支配集合'],names.map(n=>[n,set(pred(n)),set(dom.get(n)!)]),undefined,'每轮按表格顺序更新','交集排除了只出现在部分路径的结点',updates.map(n=>[names.indexOf(n),2])),'round',updates)))
      if (!updates.length) break
    }
    const backs=edges.filter(e=>dom.get(e.from)!.includes(e.to))
    if (!backs.length) frames.push(step('环有两个入口','可以经 H 或 B 进入环。I 不能支配 B，H 也不能支配 L。这里没有满足支配条件的回边，移除回边后仍有环，流图不可归约。',
      view(graph(nodes.map(n=>({...n,active:n.id==='H'||n.id==='B'})),edges.map(e=>({...e,active:e.from==='E'})),'检查两条入口路径','E → H → I 和 E → B → I'),'irreducible')))
    for (const edge of backs) {
      const {from,to}=edge
      const members=new Set([from,to]), stack=[from]
      while(stack.length) {
        for (const p of pred(stack.pop()!)) if(!members.has(p)) {members.add(p);stack.push(p)}
      }
      frames.push(step(`回边 ${from} → ${to}`,`${to} 支配 ${from}。从 ${from} 逆向沿前驱收集结点，遇到头部 ${to} 就停止扩展。自然循环为 ${set(names.filter(n=>members.has(n)))}。`,
        view(graph(nodes.map(n=>({...n,active:members.has(n.id),final:n.id===to})),edges.map(e=>({...e,active:e===edge})),
          '双框标出循环头',`Dom(${from}) = ${set(dom.get(from)!)}`),'loop',[],[...members],[from,to])))
    }
    return frames
  }
}

const region:Demo = {
  title:'把一段循环折叠为传递函数',
  controls:[select('循环次数',['零次或多次','至少一次','恰好一次']),input('写入顺序','x y x','依次填入 1 至 6 个变量 x、y 或 z，用空格隔开。')],
  presets:[{label:'连续覆盖',params:{source:'x x x'}},{label:'三个变量',params:{source:'y z x z'}}],
  how:'入口定义为 x0、y0、z0。每次赋值以静态位置编号，同一条赋值在不同轮次使用同一个编号。循环体没有内部分支。',
  build:({source,mode})=>{
    const writes=source.split(/[\s,，]+/)
    ensure(writes.length<=6 && writes.every(x=>/^[xyz]$/.test(x)),'请输入 1 至 6 个变量 x、y 或 z，用空格隔开。')
    const incoming=['x0','y0','z0'], ids=writes.map((x,i)=>x+(i+1))
    const universe=[...incoming,...ids]
    let gen:string[]=[],kill:string[]=[]
    const rows:string[][]=[]
    const view=(fig:Figure,exit?:Extract<OptimizationView,{id:'9.7'}>['exit'])=>
      withView(fig,{id:'9.7',mode,ids,incoming,gen,kill,count:rows.length,exit})
    const frames:Frame[]=[step('从基本块逐步合成','给每条赋值一个静态编号。区域的传递函数 F 把入口定义集 S 映射到 GEN ∪ (S − KILL)。',
      view(trace([row('入口定义',incoming),row('循环体',ids),row('区域摘要','F(S) = S',[0])],'先用恒等函数表示空区域')))]
    ids.forEach((id,i)=>{
      const killed=universe.filter(d=>d[0]===id[0]&&d!==id)
      gen=union([id],difference(gen,killed))
      // Normalize KILL and GEN to be disjoint for a canonical representation.
      kill=difference(union(kill,killed),gen)
      rows.push([id,set(gen),set(kill)])
      frames.push(step(`并入写操作 ${id}`,`新定义覆盖 ${id[0]} 的其他定义。删去前面区域生成的同名定义，再将 ${id} 加入 GEN。对其他变量没有影响。`,
        view(table(['合成到','GEN','KILL'],rows.map(r=>[...r]),i,'顺序合成传递函数','GEN 中保留每个被写变量的最后一个定义'))))
    })
    const pass=(s:string[])=>union(gen,difference(s,kill))
    const once=pass(incoming), start=mode==='零次或多次'?incoming:once
    let x=start
    const expand=mode!=='恰好一次'
    for(let k=1;k<=3;k++) {
      const next=expand?union(start,pass(x)):once
      const stop=sameSet(x,next)
      frames.push(step(expand?`求循环出口 · 第 ${k} 轮`:'直接套用一次摘要',expand?
        (start===incoming?'允许零次执行，须保留入口定义。':'先强制执行一次，零次执行的路径已排除。')+
        (stop?'合并后集合已稳定。':'再并入执行一轮后的定义。'):
        '恰好执行一次时，只需计算 F(入口)。未被写过的变量仍保留入口定义。',
        view(trace([row('起始 B',start),row('当前 X',x),row('再过一轮',pass(x)),row('出口',next,range(next.length),'teal')],
          expand?'X ← B ∪ F(X)':'出口 = F(入口)',`仍可到达出口的入口定义为 ${set(intersect(incoming,next))}`),
          {start,x,after:pass(x),next,stop})))
      if(stop) break
      x=next
    }
    return frames
  }
}

const symbolic:Demo={
  title:'用一次加法追踪仿射表达式',
  controls:[input('初值与步长','2 3','用空格隔开的两个整数，绝对值不超过 30。','start'),
    input('比例与偏移','4 1','在 t = a × i + b 中填入 a、b，绝对值不超过 30。','coeff'),
    num('迭代次数',5,2,9)],
  presets:[{label:'倒序访问',params:{start:'8 -2',coeff:'4 0',n:'5'}},{label:'循环不变量',params:{start:'0 1',coeff:'0 7',n:'4'}}],
  how:'给出 i 的初始值和步长，推导 t 的增量。对照逐轮代入与递推结果。这里使用精确整数，不考虑溢出和地址越界。',
  build:({start,coeff,n})=>{
    const [a,b]=parseInts(coeff,2,2,30),[init,d]=parseInts(start,2,2,30)
    const first=a*init+b,delta=a*d
    const formula=`t = ${a} × i ${signed(b)}`
    const view=(fig:Figure,k:number)=>withView(fig,{id:'9.8',a,b,init,d,first,delta,n:+n,formula,k})
    const increment=d===0?'保持不变':d<0?`减少 ${-d}`:`增加 ${d}`
    const frames=[step('选择参考变量 i',`每次迭代 i ${increment}。将 i 写成迭代号 k 的函数，代入 ${formula}。`,
      view(trace([row('参考变量',`i(k) = ${init} + ${atom(d)} × k`),row('派生值',formula),row('初值',String(first),[0])],'从 k = 0 开始编号'),-2)),
      step('消去相同项',`t(i + d) − t(i) = a × d = ${delta}。这个增量与 i 无关，可以在循环外算好。`,
        view(trace([row('当前',formula),row('下一轮',`t′ = ${a} × (i ${signed(d)}) ${signed(b)}`),row('递推',`t′ = t ${signed(delta)}`,[0],'teal')],'相邻两轮只相差一个常量'),-1))]
    const rows:string[][]=[]
    let t=first
    for(let k=0;k<+n;k++){
      const i=init+d*k,expected=a*i+b
      rows.push([String(k),String(i),String(expected),String(t),expected===t?'相等':'不同'])
      frames.push(step(`第 ${k+1} 轮 · i = ${i}`,`直接求值为 ${a} × ${atom(i)} ${signed(b)} = ${expected}。`+
        (k===0?'递推版本从循环外算好的初值开始。':delta===0?'增量为零，t 可作为循环不变量。':`上轮的 ${t-delta} ${signed(delta)} 也得到 ${t}。`),
        view(table(['k','i','直接代入','递推 t','核对'],rows.map(r=>[...r]),k,formula,`t(k) = ${first} + ${atom(delta)} × k`),k)))
      t+=delta
    }
    return frames
  }
}

export const optimization: Record<string,Demo> = {
  '9.1':redundancy,'9.2':dataflow,'9.3':lattice,'9.4':propagation,
  '9.5':partial,'9.6':loops,'9.7':region,'9.8':symbolic
}
