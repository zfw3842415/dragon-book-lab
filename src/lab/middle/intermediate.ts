import {
  ensure, input, num, parseInts, range, select, step, table,
  type Demo, type Edge, type Figure, type Frame, type Node,
} from '../model'
import { align, sample, unique } from './shared'
import { expression, parse, post, tree, treeName } from './tree'

// Keep occurrence ids distinct from value numbers. A repeated leaf can use the
// same value as an earlier leaf while remaining a different spot in the source.
export type ValueNumber = {occurrence:string; number:string; reused:boolean}
export type NumberedGraph = Extract<Figure,{kind:'graph'}> & {numbering:ValueNumber[]}
export type TypedGraph = Extract<Figure,{kind:'graph'}> & {widened:string[]}

const dag: Demo = {
  title:'把重复子树折叠成 DAG',
  intro:'给叶子和运算分配值编号。已经见过相同的操作和输入时，第二条边会回到已有结点。',
  controls:[select('匹配规则',['保持顺序','允许交换']),expression('(a+b)*(a+b)')],
  presets:[
    sample('操作数反转','(a+b)*(b+a)'),sample('减法不可交换','(a-b)+(b-a)',{mode:'允许交换'}),
    sample('共享叶子','(x+y)*(x-z)'),
  ],
  how:'假设变量值固定、整数运算有定义且无副作用。允许交换时只对 + 和 * 的两个值编号排序。',
  build({source,mode}){
    const root = parse(source), order = post(root)
    const intern = new Map<string,string>(), ids = new Map<string,string>()
    const entries:{id:string; op:string; kids:string[]; level:number}[] = []
    const events = order.map(n=>{
      const kids = n.kids.map(c=>ids.get(c.id)!)
      const sorted = mode==='允许交换' && ['+','*'].includes(n.op) ? [...kids].sort() : kids
      const key = n.op+'('+sorted.join(',')+')'
      const exists = intern.has(key), id = intern.get(key) ?? String(entries.length+1)
      if(!exists) {
        intern.set(key,id)
        entries.push({id,op:n.op,kids,level:0})
      }
      ids.set(n.id,id)
      return {n,id,key,exists}
    })
    // Parents are interned after children, so a reverse pass finds the longest root path.
    for(const e of [...entries].reverse()) for(const id of e.kids) {
      const child = entries[+id-1]
      child.level = Math.max(child.level,e.level+1)
    }
    const visible = new Set<string>()
    const numbering:ValueNumber[] = []
    let saved = 0
    function draw(hot:string,caption:string):NumberedGraph {
      const nodes:Node[] = [], edges:Edge[] = []
      for(const e of entries.filter(v=>visible.has(v.id))) {
        const layer = entries.filter(v=>v.level===e.level)
        const x = layer.length===1?50:10+80*layer.indexOf(e)/(layer.length-1)
        const y = root.depth ? 11+72*e.level/root.depth : 46
        nodes.push({id:e.id,x,y,label:e.op,note:'#'+e.id,active:e.id===hot,shape:e.kids.length?'circle':'rect'})
        e.kids.forEach((id,i)=>edges.push({
          from:e.id, to:id, active:e.id===hot,
          bend:e.kids[0]===e.kids[1]?(i?-34:34):0,
        }))
      }
      return {kind:'graph',nodes,edges,caption,numbering:[...numbering],footer:'唯一结点 '+visible.size+' 个    省去 '+saved+' 次运算'}
    }
    const frames = [step('从原始树开始','相同的词素可能出现在多个位置。先给每次出现独立的结点，再按从子到父的顺序查表。',tree(root,{caption:source}))]
    for(const e of events) {
      visible.add(e.id)
      numbering.push({occurrence:e.n.id,number:e.id,reused:e.exists})
      if(e.exists && e.n.kids.length) saved++
      frames.push(step((e.exists?'复用':'建立')+' #'+e.id+'  '+treeName(e.n),
        (e.n.kids.length?'按键 '+e.key+' 查找。':'以操作数 '+e.n.op+' 为键。')+
        (e.exists?'已有相同值编号，父结点可以直接引用它。':'首次遇到这个值，为它保留独立结点。'),
        draw(e.id,source+'    '+e.key+' → #'+e.id)))
    }
    return frames
  },
}

const threeAddress: Demo = {
  title:'把一棵树拆成三地址指令',
  intro:'每次只翻译一个二元运算。切换表示方式，看后面的指令如何找到前面的结果。',
  controls:[select('表示',['四元式','三元式','间接三元式']),expression('(a+b)*(c-d)')],
  presets:[sample('左侧嵌套','((a+b)*c)-d'),sample('两处子表达式','a*b+c*d'),sample('重复计算','(a+b)*(a+b)')],
  how:'三元式从 0 编号，括号指向记录本身。间接三元式额外维护执行指针序列，这里采用从左到右的后序。',
  build({source,mode}) {
    const root = parse(source), address = new Map<string,string>()
    const quad = mode==='四元式', indirect = mode==='间接三元式'
    const head = quad?['行','op','arg₁','arg₂','result']:['记录','op','arg₁','arg₂']
    const data:string[][] = []
    const draw = (footer:string)=>table(head,data.map(r=>r.slice()),data.length-1,
      indirect?'执行指针  '+range(data.length).map(i=>'→ ('+i+')').join(' '):source,footer)
    const frames = [step('先确定子表达式的地址','名字和常数可直接作操作数。只有运算结点才需要生成新记录。',tree(root,{caption:source}))]
    for(const n of post(root)) {
      if(!n.kids.length){ address.set(n.id,n.op);continue }
      const [a,b] = n.kids.map(k=>address.get(k.id)!), i=data.length
      const res = quad?'t'+(i+1):'('+i+')'
      address.set(n.id,res)
      data.push([String(i),n.op,a,b,...(quad?[res]:[])])
      frames.push(step('生成 '+res+' = '+a+' '+n.op+' '+b,
        '子表达式 '+treeName(n)+' 的两个输入已经就绪。'+(quad?'把结果名字写入第四个字段。':indirect?'执行表追加指向记录 '+i+' 的指针。重排执行表时，数据依赖仍引用原记录。':'让消费者用记录号 '+res+' 引用这个结果。'),
        draw('本次结果  '+res)))
    }
    const answer = address.get(root.id)!
    frames.push(step('结果位于 '+answer, data.length?'共生成 '+data.length+' 条运算记录。这里逐个翻译树结点，没有合并相同的子树。':'只有一个操作数，地址本身就是结果，无需生成运算指令。',
      data.length ? draw('最终结果  '+answer) : tree(root,{hot:[root.id],footer:'结果  '+answer})))
    return frames
  },
}

const fields: Demo = {
  title:'为记录字段安排字节偏移',
  intro:'试着交换两个字段，观察对齐要求插入了多少空隙，以及下一条记录从哪里开始。',
  controls:[
    select('布局',['自然对齐','紧密排列']),
    input('记录字段','char tag, int n, double x, char ok','用逗号隔开 1 至 6 个“类型 名字”。支持 char、short、int、double。','source',128),
  ],
  presets:[
    sample('重新排列','double x, int n, char tag, char ok'),
    sample('内部空隙','char a, double b'),sample('尾部空隙','double b, char a'),
  ],
  how:'本机模型令四种类型的宽度分别为 1、2、4、8 字节。自然对齐时，字段的对齐量等于宽度，记录按最大对齐量取整。',
  build({mode,source}){
    const declarations = source.split(/[,，]/)
    ensure(declarations.length>=1 && declarations.length<=6,'记录中最多安排 6 个字段。')
    const list = declarations.map(d=>{
      const match = d.trim().match(/^(char|short|int|double)\s+([a-z][a-z0-9_]{0,5})$/)
      ensure(match,'字段请写成 int count 这样的形式。名字最多 6 个字符，以小写字母开头。')
      const [,type,name] = match
      const widths:Record<string,number> = {char:1,short:2,int:4,double:8}
      ensure(!(name in widths),'字段名不能使用类型关键字。')
      return {type,name,width:widths[type],alignment:mode==='自然对齐'?widths[type]:1}
    })
    ensure(unique(list.map(f=>f.name)).length===list.length,'同一条记录中的字段不能重名。')
    const max = Math.max(...list.map(f=>f.alignment)), data:string[][] = []
    let end = 0, bytes = 0
    const draw = (i:number,footer:string)=>table(['字段','类型','宽度','对齐','偏移','前补'],data.map(r=>[...r]),i,'单位为字节    记录对齐量 '+max,footer)
    const frames:Frame[] = []
    for(const [i,f] of list.entries()) {
      const start = align(end,f.alignment), pad = start-end
      data.push([f.name,f.type,String(f.width),String(f.alignment),String(start),String(pad)])
      frames.push(step('放置 '+f.name+'，偏移 '+start,
        '上一边界为 '+end+'。'+(pad?'向上取到 '+f.alignment+' 的倍数，补 '+pad+' 字节。':'已经满足对齐要求。')+'字段占区间 ['+start+', '+(start+f.width)+')。',
        draw(i,'下一个可用偏移  '+(start+f.width))))
      end = start+f.width
      bytes += f.width
    }
    const total = align(end,max)
    frames.push(step('记录总宽度 '+total+' 字节','字段净宽 '+bytes+' 字节，内部补齐 '+(end-bytes)+' 字节，尾部补齐 '+(total-end)+' 字节。按这个跨度排列数组元素，每个记录的起点都满足对齐要求。',
      draw(-1,'净宽 '+bytes+'  +  填充 '+(total-bytes)+'  =  '+total+' 字节')))
    return frames
  },
}

const indexAddress:Demo = {
  title:'沿数组下标计算地址',
  intro:'矩阵中的同一格，在两种内存布局下会落在哪里？每格标出从 0 开始的线性序号。',
  controls:[
    select('布局',['行优先','列优先']),
    input('行数和列数','4 5','填两个正整数，最多 6 行、8 列。','dims',12),
    input('行、列下标','2 1','先写行，再写列，以空格隔开。下标从 0 开始。','source',12),
    num('元素宽度（字节）',4,1,16,'width'), num('基地址',1000,0,9999,'base'),
  ],
  presets:[sample('首元素','0 0'),sample('换到右上角','0 4'),sample('比较同一格','2 1',{mode:'列优先'})],
  how:'先跨过完整的行或列，再在其中定位。元素序号乘以字节宽度才是地址偏移量。',
  build({mode,dims,source,width,base}) {
    const [h,w] = parseInts(dims,2,2,8), [i,j] = parseInts(source,2,2,99)
    ensure(h>0&&h<=6&&w>0,'数组须有 1 至 6 行、1 至 8 列。')
    ensure(i>=0&&i<h&&j>=0&&j<w,'下标越界。行下标为 0 至 '+(h-1)+'，列下标为 0 至 '+(w-1)+'。')
    const horizontal = mode==='行优先', unit = horizontal?'行':'列'
    const stride = horizontal?w:h, major = horizontal?i:j, minor = horizontal?j:i
    const start = major*stride, linear = start+minor, delta=linear * +width, addr=+base+delta
    const ids = range(w*h), order = ids.map(k=>horizontal?k:(k%w)*h+Math.floor(k/w))
    const target = i*w+j
    const draw = (active:number[],prefix:number,footer:string):Figure=>({
      kind:'matrix',w,h,active,visited:ids.filter(k=>order[k]<prefix),labels:order.map(String),
      caption:mode+'    A['+i+']['+j+']    '+h+' × '+w, footer,
    })
    return [
      step('先检查两个下标','行 '+i+' 和列 '+j+' 都在合法范围。图中位置始终按矩阵坐标绘制，格内数字表示内存顺序。',draw([target],0,'首地址 '+base+'    元素宽 '+width+' 字节')),
      step('跨过 '+major+' 个完整'+unit,'每'+unit+'有 '+stride+' 个元素。跳到目标'+unit+'的开头，需要越过 '+start+' 个元素。',draw(ids.filter(k=>Math.floor(order[k]/stride)===major),start,major+' × '+stride+' = '+start)),
      step('再前进 '+minor+' 个位置','目标格的线性序号是 '+linear+'，也是它前面的元素总数。',draw([target],linear,start+' + '+minor+' = '+linear)),
      step('换算成 '+delta+' 字节','下标以元素计，机器按字节编址。用元素序号乘以每个元素的宽度。',draw([target],linear,linear+' × '+width+' = '+delta)),
      step('最终地址 '+addr,'把偏移加到基地址。取值指令从这里开始读 '+width+' 字节，最后一个字节的地址为 '+(addr + +width-1)+'。',draw([target],linear,base+' + '+delta+' = '+addr)),
    ]
  },
}

const checkTypes:Demo = {
  title:'逐个检查运算的类型',
  intro:'让类型从叶子向上传递。算术结点遇到两个不同类型时，是插入转换指令，还是报告错误？',
  controls:[
    select('数值规则',['允许拓宽','严格同型']),
    expression('i+r*2'),
    input('变量类型','i:int r:real b:bool','用空格分隔名字和类型的绑定，如 a:int b:bool。可用 int、real、bool。','env',90),
  ],
  presets:[
    sample('布尔值参与加法','i+b'),sample('两次拓宽','(i+2)*r+3'),
    sample('严格检查','i*r',{mode:'严格同型'}),sample('未声明名字','q+2'),
  ],
  how:'数字字面量均为 int。允许拓宽时，混合数值运算先把 int 转为 real。两个 int 相除仍返回 int，bool 不能参与算术。',
  build({mode,source,env}) {
    const bindings = new Map<string,string>()
    for(const part of env.trim().split(/[\s,，]+/).filter(Boolean)){
      const m = part.match(/^([a-z]):(int|real|bool)$/)
      ensure(m,'变量类型请写成 i:int r:real b:bool，名字是单个小写字母。')
      ensure(!bindings.has(m[1]),'变量 '+m[1]+' 重复声明，请只指定一种类型。')
      bindings.set(m[1],m[2])
    }
    const root = parse(source), types = new Map<string,string>()
    const widened:string[]=[]
    const draw = (id:string,footer:string,fail=false):TypedGraph=>Object.assign(tree(root,{
      hot:[id],done:types.keys(),notes:types,caption:source,footer,upward:true,
      tint:n=>fail&&n.id===id?'rose':types.get(n.id)==='real'?'violet':undefined,
    }) as Extract<Figure,{kind:'graph'}>,{widened:[...widened]})
    const frames = [step('建立类型环境','先查变量声明，再应用运算符的类型规则。常量直接从字面量得到类型。',draw('','已登记 '+bindings.size+' 个变量'))]
    for(const n of post(root)) {
      const [l,r] = n.kids
      let type = /^\d+$/.test(n.op)?'int':bindings.get(n.op)
      let error = ''
      if(!l){
        if(!type) error = '找不到 '+n.op+' 的类型声明，无法确定使用它的运算是否合法。'
      } else {
        const a=types.get(l.id)!, b=types.get(r.id)!
        if(a==='bool'||b==='bool') error = '算术运算 '+n.op+' 需要两个数值，当前左右类型为 '+a+' 和 '+b+'。'
        else if(a!==b && mode==='严格同型') error = '此规则要求左右类型相同。需要显式地把 int 转成 real。'
        else {
          type = a===b ? a : 'real'
          if(a!==b){
            const child = a==='int'?l:r
            widened.push(child.id)
            frames.push(step('为'+(a==='int'?'左':'右')+'操作数插入转换',
              treeName(child)+' 的类型是 int。转换只作用于这个使用位置，变量原来的声明保持不变。',
              draw(child.id,'intToReal('+child.name+') → real')))
          }
        }
      }
      if(error){
        types.set(n.id,'错误')
        frames.push(step('类型检查停止',error,draw(n.id,'问题位于 '+treeName(n),true)))
        return frames
      }
      types.set(n.id,type!)
      frames.push(step(treeName(n)+' 的类型为 '+type,
        l?'两个操作数都能以 '+type+' 参与运算，结果类型沿边传给上层。':bindings.has(n.op)?'从环境读取 '+n.op+' 的声明类型 '+type+'。':'整数常量的类型为 int。',
        draw(n.id,(n===root?'结果类型 '+type+'    ':'')+'已插入 '+widened.length+' 次拓宽转换')))
    }
    return frames
  },
}

export const intermediate:Record<string,Demo> = {
  '6.1':dag,'6.2':threeAddress,'6.3':fields,'6.4':indexAddress,'6.5':checkTypes,
}
