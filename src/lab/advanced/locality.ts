import {ensure,input,num,parseInts,range,row,select,step,table,trace,type Demo,type Frame} from '../model'
import {signed,uniq} from './common'

const strategies=['连续分块','循环分配','空闲先取']

export function distribute(costs:number[],cores:number,mode:string) {
  const loads=range(cores).map(()=>0)
  const tasks=costs.map((cost,i)=>{
    const processor=mode==='连续分块'?Math.floor(i*cores/costs.length):
      mode==='循环分配'?i%cores:loads.indexOf(Math.min(...loads))
    const start=loads[processor]
    loads[processor]+=cost
    return {processor,start,cost,end:loads[processor]}
  })
  return {tasks,loads,total:Math.max(...loads)}
}

const workload:Demo={
  title:'让最后一个处理器早点收工',
  controls:[select('分工方式',strategies),input('每轮的耗时','8 7 6 5 2 1 1 2','用空格隔开 4 至 12 个正整数，每轮最多 20 拍。'),num('处理器数',3,2,4,'cores')],
  presets:[{label:'前重后轻',params:{source:'9 9 7 6 3 3 1 1'}},{label:'交替负载',params:{source:'9 1 9 1 9 1 9 1',cores:'2'}}],
  how:'各轮完全独立，处理器速度相同。连续分块按 ⌊i × 处理器数 / 任务数⌋ 分配，空闲先取按任务编号派发。暂不计通信和调度开销。',
  build:({mode,cores,source})=>{
    const costs=parseInts(source,4,12,20), p=+cores
    ensure(costs.every(t=>t>0),'每轮耗时须为 1 至 20 的整数。')
    const {tasks,total}=distribute(costs,p,mode)
    const work=costs.reduce((a,b)=>a+b,0)
    const lower=Math.max(...costs,Math.ceil(work/p))
    const frames=tasks.map(({processor,start,cost,end},i)=>{
      const rows=range(p).map(core=>{
        const busy=tasks.slice(0,i+1).flatMap((a,j)=>a.processor===core?[{...a,j}]:[])
        return row('P'+core,busy.map(a=>`T${a.j} · ${a.cost}`),core===processor?[busy.length-1]:[],'blue',
          (busy.at(-1)?.end??0)+' 拍')
      })
      return step(`把 T${i} 交给 P${processor}`,`任务占 ${cost} 拍，从时刻 ${start} 排到 ${end}。`+
        (mode==='空闲先取'?'优先选择当前最早空闲的处理器，同拍时选编号最小者。':'任务归属只由编号决定，即使别的处理器空闲也不转移。'),
        trace(rows,mode+' · 每张卡片标注任务和耗时',`总工作量 ${work} 拍 · 最短时间下界 ${lower} 拍`))
    })
    frames.push(step(`最晚完成于时刻 ${total}`,
      `并行加速比为 ${work} / ${total} ≈ ${(work/total).toFixed(2)}。所有处理器共空闲 ${p*total-work} 拍，等待最慢的任务也会影响效率。`,
      table(['分工','各处理器耗时','完成时间','效率'],strategies.map(s=>{
        const other=distribute(costs,p,s)
        return [s,other.loads.join(' · '),String(other.total),(100*work/(p*other.total)).toFixed(1)+'%']
      }),strategies.indexOf(mode),'同一批迭代的不同分工','效率 = 总工作量 / (处理器数 × 完成时间)')))
    return frames
  }
}

class LruCache {
  readonly lines:string[]=[]
  misses=0
  constructor(readonly capacity:number) {}
  access(line:string) {
    const index=this.lines.indexOf(line)
    if (index<0) this.misses++
    else this.lines.splice(index,1)
    this.lines.unshift(line)
    const removed=this.lines.length>this.capacity?this.lines.pop():undefined
    return {hit:index>=0,removed}
  }
}
const orders=['i j k','i k j','2×2 分块']
const block=(v:number)=>Math.floor(v/2)
function compareKey(a:number[],b:number[]) {
  for (let i=0;i<a.length;i++) if(a[i]!==b[i])return a[i]-b[i]
  return 0
}

export function multiply(n:number,mode:string,capacity:number,line:number) {
  const cache=new LruCache(capacity)
  const cells=range(n*n)
  const a=cells.map(x=>Math.floor(x/n)+x%n+1)
  const b=cells.map(x=>Math.floor(x/n)===x%n?2:1)
  const c=cells.map(()=>0)
  const triples=range(n).flatMap(i=>range(n).flatMap(j=>range(n).map(k=>({i,j,k,
    key:mode===orders[0]?[i,j,k]:mode===orders[1]?[i,k,j]:[block(i),block(j),block(k),i,k,j]}))))
  triples.sort((a,b)=>compareKey(a.key,b.key))
  const progress=triples.map(({i,j,k})=>{
    const ai=i*n+k,bi=k*n+j,ci=i*n+j
    const old=c[ci]
    c[ci]+=a[ai]*b[bi]
    const touches=[ai,bi,ci].map((index,m)=>{
      const lineId='ABC'[m]+Math.floor(index/line)
      const {hit,removed}=cache.access(lineId)
      // C may already evict A when only two lines fit. Keep all three LRU states.
      return {lineId,hit,removed,lines:[...cache.lines]}
    })
    return {i,j,k,ai,bi,ci,old,result:c[ci],sums:[...c],touches,misses:cache.misses}
  })
  return {a,b,c,progress,misses:cache.misses}
}

export type ProductPlan = ReturnType<typeof multiply> & {
  size:number; capacity:number; line:number; mode:string; tiled:boolean
  alternatives:{mode:string; misses:number}[]
}

// Keep the shared trace on the summary only, so serializing all the frames is linear.
type ProductSummary = Frame & {product:ProductPlan}
export function productPlan(frames:Frame[]):ProductPlan|undefined {
  return (frames.at(-1) as Partial<ProductSummary>|undefined)?.product
}

const multiplication:Demo={
  title:'同一份矩阵乘法，三条访存路线',
  controls:[select('循环次序',orders),num('矩阵阶数',3,2,4),num('高速缓存行数',4,2,8,'capacity'),num('每行元素数',2,1,4,'line')],
  presets:[{label:'逐列读取 B',params:{mode:orders[0],n:'4',capacity:'4',line:'2'}},{label:'逐行读取 B',params:{mode:orders[1],n:'4',capacity:'4',line:'2'}},{label:'小块计算',params:{mode:orders[2],n:'4',capacity:'4',line:'2'}}],
  how:'三个矩阵按行存储并各自按缓存行对齐。空缓存采用全相联 LRU 和写分配。每次乘加依次访问 A、B、C，C 的读改写计一次访问。分块依次按块 i、j、k 和块内 i、k、j 扫描。',
  build:({mode,n,capacity,line})=>{
    const size=+n
    const run=multiply(size,mode,+capacity,+line)
    const {a,b,c,progress,misses}=run
    const visA=new Set<number>(),visB=new Set<number>()
    const frames:Frame[]=progress.map(({i,j,k,ai,bi,old,result,touches,misses},index)=>{
      visA.add(ai);visB.add(bi)
      const access=touches.map(({lineId,hit})=>lineId+(hit?' 命中':' 缺失')).join(' · ')
      return step(`累加 C[${i},${j}] · k = ${k}`,
        `${old} + ${a[ai]} × ${b[bi]} = ${result}。${access}。行号按各矩阵的起点分别计算。`,
        {kind:'matrix',w:size,h:size,active:[ai],visited:[...visA],labels:a.map(String),title:`A[${i},${k}]`,
          second:{w:size,h:size,active:[bi],visited:[...visB],labels:b.map(String),title:`B[${k},${j}]`},
          caption:`${mode} · C[${i},${j}] 从 ${old} 增至 ${result}`,
          footer:`已访问 ${3*(index+1)} 次 · 缺失 ${misses} 次 · 命中 ${3*(index+1)-misses} 次`},String(index+1))
    })
    const missesByOrder=orders.map(o=>o===mode?misses:multiply(size,o,+capacity,+line).misses)
    const summary=step('核对乘积和缓存缺失',`三种顺序都做 ${size**3} 次乘加，得到相同的 C。换序会改变同一行数据再次使用前插入的其他访问。最少缺失数为 ${Math.min(...missesByOrder)}。`,
      {kind:'matrix',w:size,h:size,active:[],visited:range(size*size),labels:c.map(String),title:'乘积 C',
        caption:`本次缺失率 ${(100*misses/(progress.length*3)).toFixed(1)}%`,
        footer:'缺失次数 · '+orders.map((o,i)=>o+'  '+missesByOrder[i]).join('  /  ')})
    const last:ProductSummary={...summary,product:{
      ...run,size,capacity:+capacity,line:+line,mode,tiled:mode===orders[2],
      alternatives:orders.map((mode,i)=>({mode,misses:missesByOrder[i]}))
    }}
    frames.push(last)
    return frames
  }
}

const iteration:Demo={
  title:'把双重循环排成一条访问路径',
  controls:[select('迭代域',['下三角','完整方阵','上三角'],'shape'),select('先后次序',['按行','按列','反对角线']),num('边长',5,2,7)],
  how:'行坐标 i、列坐标 j 从 0 开始。格子中填执行顺序，× 表示不在迭代域内。这里假设迭代互相独立，可以自由换序。',
  build:({mode,shape,n})=>{
    const size=+n
    const domain=shape==='下三角'?'j ≤ i':shape==='上三角'?'i ≤ j':'全部坐标'
    const points=range(size*size).map(index=>{
      const i=Math.floor(index/size),j=index%size
      return {i,j,index,valid:shape==='下三角'?j<=i:shape==='上三角'?i<=j:true,
        order:mode==='按行'?[i,j]:mode==='按列'?[j,i]:[i+j,i]}
    })
    const ordered=points.filter(p=>p.valid).sort((a,b)=>compareKey(a.order,b.order))
    const labels:string[]=points.map(p=>p.valid?'·':'×'),visited:number[]=[]
    const key=mode==='按行'?'(i, j)':mode==='按列'?'(j, i)':'(i+j, i)'
    return ordered.map(({i,j,index,order},k)=>{
      labels[index]=String(k+1)
      visited.push(index)
      const first=k===0||ordered[k-1].order[0]!==order[0]
      return step(`第 ${k+1} 个点 (${i}, ${j})`,
        `排序键 ${key} = (${order.join(', ')})。`+
        (k===ordered.length-1?`一共执行 ${ordered.length} 次。更换次序保留同一批点。`:
          first?'首坐标开启新的一组，第二个坐标在这一组内从小到大。':'首坐标相同，比较排序键的第二个坐标。'),
        {kind:'matrix',w:size,h:size,labels:[...labels],active:[index],visited:[...visited],title:'行 i · 列 j',
          caption:`0 ≤ i, j < ${size} · ${domain}`,footer:`${mode} · 已执行 ${k+1} / ${ordered.length}`})
    })
  }
}

const affine:Demo={
  title:'下标矩阵把迭代点送到哪里？',
  controls:[input('行下标系数','0 1 0','u = a i + b j + c，依次填入 a、b、c，绝对值不超过 5。','u'),
    input('列下标系数','1 0 0','v = d i + e j + f，依次填入 d、e、f，绝对值不超过 5。','v'),num('边长',4,2,6)],
  presets:[{label:'转置',params:{u:'0 1 0',v:'1 0 0'}},{label:'投影',params:{u:'1 0 0',v:'0 0 1'}},{label:'错位',params:{u:'1 0 0',v:'1 1 0'}}],
  how:'左边是迭代域，右边是同样大小的目标数组。逐点代入两行系数，观察哪些点落到同一单元。越界只记录坐标，不访问数组。',
  build:({u,v,n})=>{
    const [a,b,c]=parseInts(u,3,3,5),[d,e,f]=parseInts(v,3,3,5)
    const det=a*e-b*d,size=+n
    const cells=range(size*size),counts=cells.map(()=>0)
    let outside=0,reuse=0
    const formula=(p:number,q:number,r:number)=>`${p}i ${signed(q)}j ${signed(r)}`
    const caption=`u = ${formula(a,b,c)}   ·   v = ${formula(d,e,f)}`
    const frames:Frame[]=cells.map(index=>{
      const i=Math.floor(index/size),j=index%size
      const x=a*i+b*j+c,y=d*i+e*j+f
      const valid=x>=0&&y>=0&&x<size&&y<size
      const slot=x*size+y
      if(!valid)outside++
      else if(++counts[slot]>1)reuse++
      const note=!valid?'该坐标超出目标范围，先检查边界。':counts[slot]>1?
        `另一个迭代已访问此处，累计 ${counts[slot]} 次。`:'这是此单元的第一次访问。'
      return step(`(${i}, ${j}) → (${x}, ${y})`,`将 i = ${i}、j = ${j} 代入两条下标式。${note}`,
        {kind:'matrix',w:size,h:size,active:[index],visited:range(index),labels:cells.map(p=>`${Math.floor(p/size)},${p%size}`),title:'迭代 (i, j)',
          second:{w:size,h:size,active:valid?[slot]:[],visited:cells.filter(p=>counts[p]>0),labels:counts.map(t=>t?String(t):'·'),title:'A[u, v] 的访问次数'},
          caption,footer:`不同单元 ${counts.filter(Boolean).length} · 重复 ${reuse} · 越界 ${outside}`})
    })
    frames.push(step('检查映射是否一一对应',`线性部分的行列式为 ${det}。`+(det?
      '非零说明不同迭代不会映射到同一个坐标。坐标是否越界仍须单独判断。':
      '存在被压缩的方向。有限迭代域内是否真的出现重合，还要看整数点和边界。'),
      trace([row('迭代点',String(size*size)),row('不同单元',String(counts.filter(Boolean).length),[0],'teal'),
        row('重复访问',String(reuse),[0],'amber'),row('越界',String(outside),[0],outside?'rose':'gray')],caption,'只统计落入数组范围内的重复访问')))
    return frames
  }
}

const reuse:Demo={
  title:'找到同一缓存行的上一次访问',
  controls:[select('引用点',['两条引用','只用 R']),input('步长和相对偏移','1 2','R 每轮移动 0 至 6 格，S 比 R 多出的偏移为 −6 至 6。用空格隔开。'),
    num('迭代次数',5,2,9),num('每行元素数',2,1,5,'line'),num('可容纳行数',2,1,5,'capacity')],
  presets:[{label:'组时间复用',params:{mode:'两条引用',source:'1 1',line:'1',capacity:'2'}},
    {label:'自空间复用',params:{mode:'只用 R',source:'1 0',line:'4',capacity:'2'}},
    {label:'复用却缺失',params:{mode:'两条引用',source:'0 5',line:'2',capacity:'1'}}],
  how:'每轮先读 R，再读可选的 S。比较同一缓存行最近两次引用，区分自复用与组复用，以及时间复用与空间复用。缓存按 LRU 淘汰，左端是最近使用的行。',
  build:({mode,source,n,line,capacity})=>{
    const [stride,delta]=parseInts(source,2,2,6)
    ensure(stride>=0,'步长须为 0 至 6 的整数。')
    const two=mode==='两条引用'
    const base=two?Math.max(0,-delta):0
    const references=range(+n).flatMap(i=>(two?['R','S']:['R']).map(name=>{
      const slot=base+i*stride+(name==='S'?delta:0)
      return {i,name,slot,tag:String(Math.floor(slot/+line))}
    }))
    const cache=new LruCache(+capacity)
    const last=new Map<string,typeof references[number]>()
    const display=(tag:string)=>`${+tag*+line}–${(+tag+1)*+line-1}`
    const address=(r:typeof references[number])=>`${r.name}${r.i} → A[${r.slot}]`
    const frames:Frame[]=references.map((r,k)=>{
      const prior=last.get(r.tag)
      const {hit,removed}=cache.access(r.tag)
      last.set(r.tag,r)
      const kind=prior?(prior.name===r.name?'自':'组')+(prior.slot===r.slot?'时间复用':'空间复用'):'首次触及'
      const note=prior?`上次由 ${prior.name} 读取 ${prior.slot===r.slot?'同一个元素':'同一行的另一个元素'}。`:'这条缓存行此前从未被请求。'
      return step(address(r)+' · '+(hit?'命中':'缺失'),note+
        (prior&&!hit?'中途该行已被淘汰，有复用机会仍会缺失。':removed!==undefined?'本次替换掉下标 '+display(removed)+' 所在行。':'先把当前行放到最近使用的位置。'),
        {kind:'memory',title:'缓存内容 · 按数组下标区间标注',
          slots:range(+capacity).map(p=>({label:cache.lines[p]!==undefined?display(cache.lines[p]):'空',hot:p===0,tone:hit?'teal':'amber'})),
          side:[row('本次',address(r),[0]),row('同一行上次',prior?address(prior):'无'),row('关系',kind,[0],'violet')],
          footer:`访问 ${k+1} 次 · 命中 ${k+1-cache.misses} 次 · 缺失 ${cache.misses} 次`})
    })
    const opportunities=references.length-uniq(references.map(r=>r.tag)).length
    frames.push(step('复用机会兑现了多少？',`同一行被再次访问 ${opportunities} 次。其中 ${references.length-cache.misses} 次仍在缓存里，其余在复用前已被替换。改变容量可以检验这一区别。`,
      trace([row('R 的下标',`${base} + ${stride}i`),...(two?[row('S 的下标',`${base+delta} + ${stride}i`)]:[]),
        row('复用机会',String(opportunities)),row('命中',String(references.length-cache.misses),[0],'teal')],'局部性取决于访问次序与容量')))
    return frames
  }
}

export const locality:Record<string,Demo>={
  '11.1':workload,'11.2':multiplication,'11.3':iteration,'11.4':affine,'11.5':reuse
}
