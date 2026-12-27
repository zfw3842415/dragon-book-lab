import { ensure, fmt, input, select, step, type Demo, type Edge, type Figure, type Frame, type Node, type Tone } from '../model'
import { sample, unique } from './shared'

const objects = ['A','B','C','D','E']
const coords = [[13,45],[45,16],[83,15],[45,77],[83,77]]
const references = (initial:string) => input('对象引用',initial,'AB 表示 A 指向 B。用空格隔开，最多 9 条，限 A 至 E 间不重复的有向边。','source',64)
const rootControl = (initial:string) => input('根指向的对象',initial,'填写 A 至 E 中的字母，如 AD。留空表示没有根。','roots',16)

function rootsOf(s:string,alphabet='ABCDE'):string[] {
  const xs=s.toUpperCase().replace(/[\s,，]/g,'').split('')
  ensure(xs.every(x=>alphabet.includes(x)),'根只能指向 '+alphabet.split('').join('、')+' 中的对象。')
  return unique(xs)
}

function parseEdges(s:string,alphabet='ABCDE'):string[] {
  const xs=s.toUpperCase().split(/[\s,，]+/).filter(Boolean)
  ensure(xs.length<=9&&xs.every(x=>x.length===2&&alphabet.includes(x[0])&&alphabet.includes(x[1])&&x[0]!==x[1]),
    '每条引用写两个不同字母，例如 '+alphabet.slice(0,2)+'。仅限 '+alphabet.split('').join('、')+'，最多 9 条。')
  ensure(xs.length===unique(xs).length,'请去掉重复的引用。')
  return xs
}
const neighbors=(links:string[],id:string)=>links.filter(e=>e[0]===id).map(e=>e[1])

function reachable(roots:string[],links:string[]):Set<string> {
  const set=new Set(roots)
  for(const id of set) for(const to of neighbors(links,id)) set.add(to)
  return set
}

// The set above is in breadth-first order. Use the same order to identify the
// actual pointer that brought the collector to an object, even in a cycle.
function reachedBy(id:string,roots:string[],links:string[],seen:Set<string>) {
  if(roots.includes(id))return ''
  for(const parent of seen)if(links.includes(parent+id))return parent+id
  return ''
}

type TracePhase='roots'|'discover'|'repeat'|'scan'|'finish'|'plan'|'redirect'|'collect'
type YoungPhase='prepare'|'write'|'barrier'|'seed'|'mark'|'risk'|'collect'
type CachePhase='prepare'|'mark'|'check'|'collect'
type HeapOperation=
  | {kind:'reference'; counting:boolean; cut:boolean; reachable:string[]; marked:string[]}
  | {kind:'trace'; method:'copy'|'slide'|'sweep'; phase:TracePhase; queue:string[]; black:string[];
      addresses:Record<string,number>; forwarding:Record<string,number>; redirected:string[]}
  | {kind:'young'; phase:YoungPhase; write:string; barrier:boolean; remembered:boolean; marked:string[]; danger:string[]}
  | {kind:'cache'; phase:CachePhase; weak:boolean; target:string; cleared:boolean; marked:string[]}

// Keep the ordinary graph available to the reader, including its jump targets.
// Copy all live queues and maps at frame creation so scrubbing is reversible.
export type HeapGraph=Extract<Figure,{kind:'graph'}>&{
  heap:{roots:string[]; erased:string[]; pointer:string; op:HeapOperation}
}
type HeapView={
  roots:string[]; hot?:string; active?:string; weak?:string; erased?:Set<string>
  note:(x:string)=>string; tone?:(x:string)=>Tone; footer:string; caption?:string
  op:HeapOperation
}
function heapGraph(links:string[],v:HeapView):HeapGraph {
  const nodes:Node[]=objects.map((id,i)=>({
    id,label:id,x:coords[i][0],y:coords[i][1],active:v.hot===id,
    note:v.erased?.has(id)?'已释放':v.note(id),tone:v.erased?.has(id)?'gray':v.tone?.(id),
    shape:v.roots.includes(id)?'rect':'circle',
  }))
  const edges:Edge[]=links.filter(e=>!v.erased?.has(e[0])&&!v.erased?.has(e[1])).map(e=>{
    const back=links.includes(e[1]+e[0]),long=e.includes('A') && (e.includes('C')||e.includes('E'))
    const shift=long?(e.includes('C')?-42:42)*(e[0]==='A'?1:-1):0
    return {from:e[0],to:e[1],active:v.active===e,dashed:v.weak===e,bend:shift+(back?20:0)}
  })
  return {kind:'graph',nodes,edges,caption:v.caption??'方框是根直接指向的对象    根 '+fmt(v.roots),footer:v.footer,
    heap:{roots:[...v.roots],erased:[...v.erased??[]],pointer:v.active??'',op:v.op}}
}

const countRefs:Demo = {
  title:'删去一个根，环里的对象会怎样？',
  intro:'断开指向 A 的根，分别按引用计数和从根追踪来回收，看看哪些对象还占着空间。',
  controls:[
    select('回收策略',['引用计数','从根追踪']),
    references('AB BC CB DE'),
    input('保留的根','D','第一个根始终指向 A。填写断开它之后另外保留的根，例如 D。','roots',16),
  ],
  presets:[
    sample('孤立环','AB BC CB DE'),sample('无环链','AB BC DE'),sample('环仍可达','AB BC CB DE DB'),
  ],
  how:'每条入边和每个根贡献一次引用。表中的额外根相互独立，另一个指向 A 的根也会单独计数。',
  build({source,roots,mode}){
    const links=parseEdges(source), remain=rootsOf(roots), counting=mode==='引用计数'
    const erased=new Set<string>(), marked=new Set<string>(), live=reachable(remain,links)
    let activeRoots=['A',...remain]
    const count=(id:string)=>activeRoots.filter(x=>x===id).length+links.filter(e=>e[1]===id&&!erased.has(e[0])).length
    const draw=(hot:string,footer:string,active='')=>heapGraph(links,{
      roots:activeRoots,hot,erased,footer,active,
      op:{kind:'reference',counting,cut:activeRoots===remain,reachable:[...reachable(activeRoots,links)],marked:[...marked]},
      note:x=>counting?'计数 '+count(x):marked.has(x)?'可达':'未标记',
      tone:x=>counting?(count(x)===0?'rose':'blue'):marked.has(x)?'teal':'gray',
    })
    const frames=[
      step('根和对象共同贡献引用','A 有一个即将断开的外部引用。'+(counting?'每个对象下方显示它的入边数与根引用数之和。':'回收时只从保留下来的根出发。'),draw('A','准备断开一个指向 A 的根')),
    ]
    activeRoots=remain
    frames.push(step('断开根 → A',counting?'A 的计数减一，当前为 '+count('A')+'。检查堆上所有计数为零的对象。':'新的根集合为 '+fmt(remain)+'，已经从根断开的环不会被自动纳入起点。',draw('A','剩余根 '+fmt(remain))))
    if(counting) {
      let next:string|undefined
      while((next=objects.find(x=>!erased.has(x)&&count(x)===0))) {
        erased.add(next)
        const outgoing=neighbors(links,next)
        frames.push(step('回收 '+next,outgoing.length?'删除它发出的引用，让 '+outgoing.join('、')+' 的计数各减一。':'这个对象没有出边，不再引发计数变化。',draw(next,'已释放 '+fmt(erased))))
      }
    } else {
      for(const x of live) {
        marked.add(x)
        frames.push(step('标记 '+x,remain.includes(x)?'根直接指向 '+x+'。':'从已标记对象沿出边到达 '+x+'，重复到达只标记一次。',draw(x,'已标记 '+fmt(marked),reachedBy(x,remain,links,marked))))
      }
      for(const x of objects) if(!marked.has(x)) erased.add(x)
    }
    const stranded=objects.filter(x=>!erased.has(x)&&!live.has(x))
    frames.push(step('释放 '+erased.size+' 个对象',stranded.length?'仍有 '+fmt(stranded)+' 不可达，但各自的计数大于零。环和从环出发的引用会阻止单纯计数回收它们。':'留下的每个对象都能从某个保留的根到达。',draw('','已释放 '+fmt(erased)+'    不可达但保留 '+fmt(stranded))))
    return frames
  },
}

const tracing:Demo = {
  title:'扫描灰色对象，处理重复引用',
  intro:'在同一张对象图上比较标记清扫、标记压缩与 Cheney 半空间拷贝，观察扫描顺序和地址变化。',
  controls:[
    select('算法',['标记清扫','半空间拷贝','标记压缩']),
    references('AB AC BD CD EC'),rootControl('A'),
  ],
  presets:[
    sample('两条路径到达 D','AB AC BD CD EC'),
    sample('根在高地址','EB BC CB AD',{roots:'E'}),sample('多个根','AC DB CE BE',{roots:'AD'}),
  ],
  how:'每个对象占一格，源空间地址为 10 到 14。拷贝模式的目标空间从 20 开始。灰色对象已发现、待扫描，黑色对象已扫描完毕。',
  build({mode,source,roots}){
    const links=parseEdges(source), start=rootsOf(roots), copying=mode==='半空间拷贝', sliding=mode==='标记压缩'
    const found=new Map<string,number>(), black=new Set<string>(), erased=new Set<string>()
    const forwarding=new Map<string,number>(), redirected=new Set<string>()
    const queue:string[]=[], frames:Frame[]=[]
    const old=(x:string)=>10+objects.indexOf(x)
    let compact=false
    const draw=(phase:TracePhase,hot='',active='',footer?:string)=>heapGraph(links,{
      roots:start,erased,hot,active,
      op:{kind:'trace',method:copying?'copy':sliding?'slide':'sweep',phase,queue:[...queue],black:[...black],
        addresses:Object.fromEntries(found),forwarding:Object.fromEntries(forwarding),redirected:[...redirected]},
      note:x=>{
        const state=black.has(x)?'黑':found.has(x)?'灰':'白'
        return state+' @'+(found.get(x)??old(x))
      },
      tone:x=>black.has(x)?'teal':found.has(x)?'amber':'gray',
      footer:footer??(copying?'scan = '+(20+black.size)+'    free = '+(20+found.size):'待扫描 '+(queue.join(' → ')||'∅')),
    })
    frames.push(step('准备根集合 '+fmt(start),copying?'scan 和 free 同时指向 20。两指针之间的对象已复制但尚未扫描。':'所有对象先置白。扫描根指向的对象，逐步扩展可达范围。',draw('roots')))
    function discover(x:string,from='') {
      const link=(from||'根')+x, path=(from||'根')+' → '+x
      if(copying)redirected.add(link)
      if(found.has(x)) {
        frames.push(step('再次遇到 '+x,copying?path+' 沿转发地址找到 '+found.get(x)+'。将引用改向已有副本，避免重复搬运。':path+' 的终点已经发现，无需再次入队。',draw('repeat',x,link)))
        return
      }
      const addr=copying?20+found.size:old(x)
      found.set(x,addr)
      if(copying)forwarding.set(x,addr)
      queue.push(x)
      frames.push(step(copying?'复制 '+x+' 到 '+addr:'将 '+x+' 标为灰色',
        path+'。'+(copying?'为旧对象设置转发地址，更新这条引用，再把 free 向后移一格。':'第一次发现它，把它追加到扫描队列。'),draw('discover',x,link)))
    }
    start.forEach(x=>discover(x))
    while(queue.length) {
      const x=queue[0]
      frames.push(step('扫描 '+x,'依次查看它的每条出边。'+(copying?'此时 scan 正指向 '+found.get(x)+'。':'所有子对象登记完毕后才能把当前对象标黑。'),draw('scan',x)))
      neighbors(links,x).forEach(y=>discover(y,x))
      black.add(x)
      queue.shift()
      frames.push(step('完成 '+x+' 的扫描',queue.length?'下一项是 '+queue[0]+'。':copying?'scan 追上 free，拷贝闭包已经形成。':'灰色队列为空，剩余白色对象都不可达。',draw('finish',x)))
    }
    const live=objects.filter(x=>found.has(x))
    if(sliding) {
      live.forEach((x,i)=>forwarding.set(x,10+i))
      const map=live.map((x,i)=>x+' → '+(10+i)).join('  ')
      frames.push(step('从低地址计算新位置','按旧地址递增的顺序为活对象预留连续位置。根据映射改写根和活对象内的指针，然后才移动对象。',draw('plan','','',map||'没有需要搬移的对象')))
      // Retarget only pointers that survive the sweep, while the old slots
      // and their forwarding addresses are still readable.
      for(const link of [...start.map(x=>'根'+x),...links.filter(e=>found.has(e[0]))]){
        const target=link[1], next=forwarding.get(target)!
        if(old(target)===next)continue
        redirected.add(link)
        const field=link[0]+' → '+target, change='@'+old(target)+' → @'+next
        frames.push(step('改写 '+field,'把这条引用从原地址改为预留的新地址。对象 '+target+' 暂时还在原位，所有引用更新后再统一搬移。',
          draw('redirect',target,link,field+'    '+change)))
      }
      compact=true
      live.forEach((x,i)=>found.set(x,10+i))
    }
    objects.filter(x=>!found.has(x)).forEach(x=>erased.add(x))
    frames.push(step('保留 '+found.size+' 个对象，回收 '+erased.size+' 个',
      copying?'新空间保留可达副本，旧半空间可以整体交还。下次分配从 free 开始。':compact?'活对象在低地址连续排列，尾部留下整段空闲区。':'清扫白色对象，活对象的地址保持不变。空闲区可能分散在活对象之间。',
      draw('collect','','',copying?'scan = free = '+(20+found.size):'活对象 '+fmt(live)+'    空闲 '+erased.size+' 格')))
    return frames
  },
}

const remembered:Demo = {
  title:'一次跨代写入怎样影响下一次回收？',
  intro:'A、B 已经进入老年代，C、D、E 仍在年轻代。只回收年轻代时，怎样发现来自老年代的边？',
  controls:[
    select('写入处理',['启用写屏障','漏记写入']),
    input('新写入的引用','BC','第一个字母为 A 或 B，第二个为 C、D 或 E。','write',2),
    input('年轻代内部引用','CD DE','用空格隔开两个字母组成的引用，限 C、D、E。留空表示没有出边。'),
    input('直接指向年轻代的根','','仅填 C、D、E，留空表示没有。','roots',16),
  ],
  presets:[
    sample('整条链依赖屏障','CD DE'),
    sample('另一条根保住后半段','CD DE',{roots:'D',mode:'漏记写入'}),
    sample('年轻代有环','DE ED',{write:'AD'}),
  ],
  how:'A 是固定根，A 指向 B。写屏障记录新增的老到新引用槽。漏记模式用于演示错误，发现误回收风险就停止。',
  build({source,write,roots,mode}){
    const edge=write.toUpperCase()
    ensure(/^[AB][CDE]$/.test(edge),'跨代引用请填 AC、AD、AE、BC、BD 或 BE。')
    const young=['C','D','E'], direct=rootsOf(roots,'CDE'), links=parseEdges(source,'CDE')
    const all=['AB',...links], activeRoots=['A',...direct], barrier=mode==='启用写屏障'
    const seen=new Set<string>(), erased=new Set<string>()
    let remembered=false
    const draw=(phase:YoungPhase,hot:string,active='',danger:string[]=[]):Figure=>heapGraph(all,{
      op:{kind:'young',phase,write:edge,barrier,remembered,marked:[...seen],danger},
      roots:activeRoots,hot,active,erased,note:x=>!young.includes(x)?'老年代':danger.includes(x)?'误回收风险':seen.has(x)?'年轻 · 活':'年轻 · 白',
      tone:x=>!young.includes(x)?'violet':danger.includes(x)?'rose':seen.has(x)?'teal':'gray',
      footer:'记忆集 '+(remembered?fmt([edge[0]+'→'+edge[1]]):'∅')+'    年轻代已标记 '+fmt(seen),
    })
    const frames = [step('准备局部回收','老年代的 A 和 B 都可达。年轻代收集器不会遍历整个老年代，需要另找办法取得跨代引用。',draw('prepare','A','AB'))]
    all.push(edge)
    frames.push(step(edge[0]+' 写入指向 '+edge[1]+' 的指针','这是一条刚建立的老到新引用。'+edge[1]+' 以及它能到达的年轻对象现在都必须保留。',draw('write',edge[0],edge)))
    remembered=barrier
    frames.push(step(barrier?'登记指针槽':'省略屏障动作',barrier?'把这个指针槽加入记忆集。局部回收时读取槽内当前的引用即可。':'记忆集中缺少刚写入的边。除非还有直接根能找到它，否则局部回收会漏标。',draw('barrier',edge[1],edge)))
    const initial=unique([...direct,...(remembered?[edge[1]]:[])])
    const actual=reachable(initial,links), ideal=reachable(activeRoots,all)
    frames.push(step('年轻代从 '+fmt(initial)+' 开始','合并直接根和记忆集给出的入口，扫描范围局限在年轻代。',draw('seed','')))
    for(const x of actual) {
      seen.add(x)
      const via=initial.includes(x)?(direct.includes(x)?'根'+x:edge):reachedBy(x,initial,links,seen)
      frames.push(step('保留 '+x,initial.includes(x)?'由根或记忆集直接到达这个年轻对象。':'沿年轻代内部引用继续传递可达性。',draw('mark',x,via)))
    }
    const danger=young.filter(x=>ideal.has(x)&&!seen.has(x))
    if(danger.length) {
      frames.push(step('停止，可能误收 '+fmt(danger),'从全堆根看，这些对象仍然可达。漏掉的跨代边让局部标记结果不完整，不能安全清扫。',draw('risk',edge[1],edge,danger)))
    } else {
      young.filter(x=>!seen.has(x)).forEach(x=>erased.add(x))
      frames.push(step('安全回收 '+erased.size+' 个年轻对象',barrier?'本次可达年轻对象都已找到，老年代没有参与清扫。':'其他根恰好也能找到跨代引用的目标。一次偶然正确的结果无法保证下次仍然安全。',draw('collect','')))
    }
    return frames
  },
}

const weakCache:Demo = {
  title:'缓存中的引用该不该延长生存期？',
  intro:'令 A 作为常驻缓存，切换缓存槽的强弱，再给业务代码加一个根，观察对象是否还会被清除。',
  controls:[
    select('缓存引用',['弱引用','强引用']),
    select('缓存目标',['B','C','D'],'target'),
    input('普通强引用','BC CD','用空格分隔有向边，例如 BC CD。对象限 B 到 E。'),
    input('业务代码的根','E','填写 B、C、D、E 中的字母。留空表示业务代码不再持有对象。','roots',16),
  ],
  presets:[
    sample('只在缓存中','BC CD'),sample('业务仍在使用','BC CD EB'),
    sample('只保留下游','BC CD',{roots:'C'}),sample('孤立环','BC CB',{roots:''}),
  ],
  how:'这里只讨论普通强引用与弱引用，没有终结器。先沿实线求强可达闭包，再处理虚线所指的对象。',
  build({mode,source,roots,target}){
    const start=['A',...rootsOf(roots,'BCDE')], edges=parseEdges(source,'BCDE'), cache='A'+target
    const weak=mode==='弱引用', live=reachable(start,weak?edges:[...edges,cache])
    const seen=new Set<string>(), erased=new Set<string>()
    let cleared=false
    const draw=(phase:CachePhase,hot:string,active='')=>heapGraph(cleared?edges:[...edges,cache],{
      op:{kind:'cache',phase,weak,target,cleared,marked:[...seen]},
      roots:start,hot,active,erased,weak:weak?cache:undefined,
      note:x=>x==='A'?'缓存':seen.has(x)?'强可达':'未标记',
      tone:x=>x==='A'?'violet':seen.has(x)?'teal':'gray',
      footer:'缓存槽  '+(cleared?'空':mode+' → '+target)+'    强可达 '+fmt(seen),
    })
    const frames=[step('根包含常驻缓存 A','A 存有指向 '+target+' 的'+mode+'。'+(weak?'这条虚线不会被强标记过程跟随。':'这条边也要参与可达性传播。'),draw('prepare','A',cache))]
    for(const x of live) {
      seen.add(x)
      frames.push(step('强标记 '+x,start.includes(x)?x+' 由根直接持有。':'沿普通强引用到达 '+x+'，继续检查它的出边。',draw('mark',x,reachedBy(x,start,weak?edges:[...edges,cache],seen))))
    }
    cleared=weak&&!live.has(target)
    frames.push(step(cleared?'清空弱引用槽':'保留缓存槽',cleared?'只有弱引用可以到达 '+target+'。在回收对象之前，先把缓存槽改为空，避免悬空引用。':weak?'业务根也能沿强引用到达 '+target+'，弱引用本轮仍有效。':'缓存本身可达，其中的强引用足以保住 '+target+' 及其强引用后继。',draw('check',target,cache)))
    objects.filter(x=>!live.has(x)).forEach(x=>erased.add(x))
    frames.push(step('回收 '+erased.size+' 个对象','被清扫的对象为 '+fmt(erased)+'。'+(cleared?'后续访问将得到空值，需要按需重建缓存。':'本轮结束后缓存仍指向 '+target+'。'),draw('collect','A')))
    return frames
  },
}

export const collection: Record<string,Demo> = {
  '7.5':countRefs,'7.6':tracing,'7.7':remembered,'7.8':weakCache,
}
