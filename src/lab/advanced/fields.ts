import {ensure,input,range,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {arc,graph,intersect,point,program,set,uniq} from './common'

type Statement =
  | {op:'new';dest:string;site:string}
  | {op:'copy';dest:string;from:string}
  | {op:'store';base:string;field:string;from:string}
  | {op:'load';dest:string;base:string;field:string}

export function readPointers(source:string) {
  const lines=source.trim().split(/[\r\n;；]+/).map(s=>s.trim()).filter(Boolean)
  ensure(lines.length>0&&lines.length<=12,'请输入 1 至 12 条语句，每行一条。')
  const statements:Statement[]=lines.map((s,i)=>{
    let m=/^([a-z])\s*=\s*new\s+([A-Z])$/.exec(s)
    if(m)return {op:'new',dest:m[1],site:m[2]}
    m=/^([a-z])\s*=\s*([a-z])$/.exec(s)
    if(m)return {op:'copy',dest:m[1],from:m[2]}
    m=/^([a-z])\.([a-z]{1,5})\s*=\s*([a-z])$/.exec(s)
    if(m)return {op:'store',base:m[1],field:m[2],from:m[3]}
    m=/^([a-z])\s*=\s*([a-z])\.([a-z]{1,5})$/.exec(s)
    if(m)return {op:'load',dest:m[1],base:m[2],field:m[3]}
    throw new Error(`第 ${i+1} 条语句不能识别。请写 a = new A、p = a、a.next = b 或 q = a.next。`)
  })
  const variables=uniq(statements.flatMap(s=>[
    ...('dest' in s?[s.dest]:[]),...('base' in s?[s.base]:[]),...('from' in s?[s.from]:[])]))
  const fields=uniq(statements.flatMap(s=>'field' in s?[s.field]:[]))
  const sites=statements.flatMap(s=>s.op==='new'?[s.site]:[])
  ensure(sites.length>=1&&sites.length<=4,'请用 new A 这样的记号标出 1 至 4 个分配点。')
  ensure(uniq(sites).length===sites.length,'每个 new 使用不同的大写字母标识分配点。若要共享对象，请使用复制。')
  ensure(variables.length<=8&&fields.length<=2,'一次最多使用 8 个单字母变量和 2 种字段名。')
  return {lines,statements,variables,fields,sites}
}

type PointerFact={dest:string;object:string}
type Derivation=PointerFact & {line:number;support:string;inputs:PointerFact[]}
type Round={facts:Map<string,string[]>;added:Derivation[]}

/** Each positive inclusion reads the previous round, including both premises of a field access. */
export function solvePointers(source:string,separate=true) {
  const {lines,statements,variables,fields,sites}=readPointers(source)
  const key=(object:string,field:string)=>object+'.'+(separate?field:'*')
  const slots=[...variables,...sites.flatMap(h=>uniq(fields.map(f=>key(h,f))))]
  const facts=new Map(slots.map(k=>[k,[] as string[]]))
  const pts=(k:string)=>facts.get(k)!
  const rounds:Round[]=[]
  for(;;){
    const fresh=new Map<string,Derivation>()
    statements.forEach((s,line)=>{
      const add=(dest:string,object:string,...inputs:PointerFact[])=>{
        const id=dest+':'+object
        if(pts(dest).includes(object)||fresh.has(id))return
        const support=inputs.length?inputs.map(x=>x.dest+' → '+x.object).join('，'):'该语句提供分配点 '+object
        fresh.set(id,{dest,object,line,inputs,support})
      }
      if(s.op==='new')add(s.dest,s.site)
      if(s.op==='copy'){
        for(const h of pts(s.from))add(s.dest,h,{dest:s.from,object:h})
      }
      if(s.op==='store'){
        for(const h of pts(s.base))for(const g of pts(s.from))add(key(h,s.field),g,{dest:s.base,object:h},{dest:s.from,object:g})
      }
      if(s.op==='load'){
        for(const h of pts(s.base))for(const g of pts(key(h,s.field)))add(s.dest,g,{dest:s.base,object:h},{dest:key(h,s.field),object:g})
      }
    })
    const added=[...fresh.values()]
    if(!added.length)break
    // Copy-on-write keeps all previously recorded frames immutable.
    for(const {dest,object} of added)facts.set(dest,[...pts(dest),object].sort())
    rounds.push({facts:new Map(facts),added})
  }
  return {lines,variables,slots,sites,facts,rounds}
}

const example='a = new A\nb = new B\np = a\np.next = b\nq = a.next\nr = q'

export const fields:Demo={
  title:'沿着对象字段追踪一条指针',
  controls:[select('字段模型',['区分字段','合并字段']),
    program('指针语句',example,'每行写分配、复制、字段存储或读取。变量是小写单字母，字段名为 1 至 5 个小写字母。最多 12 行、4 个分配点、8 个变量、2 种字段。'),
    input('检查别名','r b','输入程序中两个不同的变量，用空格隔开。','query',16)],
  how:'new 后的大写字母标记分配位置。此模型只追踪这些位置，初始引用为空，忽略异常。把全部语句作为同时成立的约束，重新赋值不删除旧事实。合并字段时同一对象的全部字段记为 *。',
  presets:[{label:'跨名字读写',params:{source:example,query:'r b'}},
    {label:'不同字段',params:{source:'a = new A\nb = new B\nc = new C\na.left = b\na.right = c\nq = a.left',query:'q c'}},
    {label:'赋值次序丢失',params:{source:'p = new A\nq = p\np = new B\nr = p',query:'q r'}}],
  build:({source,query,mode})=>{
    const separate=mode==='区分字段'
    const {lines,variables,slots,sites,facts,rounds}=solvePointers(source,separate)
    const names=query.split(/[\s,，]+/)
    ensure(names.length===2&&names[0]!==names[1]&&names.every(x=>variables.includes(x)),
      '检查别名时，请用空格隔开程序中两个不同的变量。')
    const [x,y]=names
    const overlap=intersect(facts.get(x)!,facts.get(y)!)
    const frames:Frame[]=[step('从空指向集合开始',
      '先找分配点，再让复制和字段约束反复传播。变量用小写字母表示，抽象堆对象用大写字母表示。',
      trace([row('变量',variables),row('分配点',sites,range(sites.length),'violet'),
        row('待检查',names,[0,1]),row('初始关系','pts 和 hpts 均为空')],
      mode+' · 每轮只使用上一轮已有的事实','新赋值只增加候选对象，不覆盖旧对象'))]
    let count=0
    rounds.forEach(({facts:snapshot,added},i)=>{
      count+=added.length
      const first=added[0],visible=slots.filter(k=>variables.includes(k)||snapshot.get(k)!.length)
      const hot=added.map(({dest,object})=>[visible.indexOf(dest),sites.indexOf(object)+1])
      const rows=visible.map(k=>[k,...sites.map(h=>snapshot.get(k)!.includes(h)?'✓':'·')])
      const type=first.dest.includes('.')?'写入字段':i===0?'分配对象':'传递引用'
      frames.push(step(`第 ${i+1} 轮 · ${type}`,
        `以第 ${first.line+1} 条语句为例，${first.support}。据此加入 ${first.dest} → ${first.object}。本轮共新增 ${added.length} 条指向事实。`,
        table(['名字 \\ 对象',...sites],rows,undefined,lines[first.line],
          `高亮本轮新增项 · 共 ${count} 条事实 · 仅列出非空字段`,hot)))
    })
    const objectY=(i:number)=>sites.length===1?49:15+70*i/(sites.length-1)
    const nodes=[point(x,13,49,x),point(y,87,49,y),
      ...sites.map((h,i)=>({...point(h,50,objectY(i)),active:overlap.includes(h),final:overlap.includes(h)}))]
    const edges=names.flatMap(v=>facts.get(v)!.map(h=>({...arc(v,h),active:overlap.includes(h)})))
    frames.push(step('迭代不再产生新事实',
      `pts(${x}) = ${set(facts.get(x)!)}，pts(${y}) = ${set(facts.get(y)!)}。`+
      (overlap.length?'双框标出共同候选。合并路径、时间和同一分配点的实例，都会造成假别名。':'在这个封闭模型里，两者不会指向同一非空对象。'),
      graph(nodes,edges,'比较各自能到达的对象',`pts(${x}) ∩ pts(${y}) = ${set(overlap)}`)))
    const other=solvePointers(source,!separate)
    const modes=separate?[facts,other.facts]:[other.facts,facts]
    frames.push(step(overlap.length?'只能说可能别名':'共同候选为空',
      '切换字段模型，观察同一对象的不同字段是否被混合。两种模型都忽略语句先后，行号只用来定位约束。',
      table(['模型',`pts(${x})`,`pts(${y})`,'交集'],modes.map((m,i)=>{
        const a=m.get(x)!,b=m.get(y)!
        return [i?'合并字段':'区分字段',set(a),set(b),set(intersect(a,b))]
      }),separate?0:1,'控制流无关的包含分析','共同分配点不保证两个变量在运行时指向同一实例')))
    return frames
  }
}
