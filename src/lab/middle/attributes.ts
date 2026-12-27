import {
  ensure, input, num, parseInts, row, select, step, trace,
  type Demo, type Edge, type Figure, type Frame, type Node,
} from '../model'
import { cells, names, sample } from './shared'
import { expression, parse, post, tree, treeName, type Expr } from './tree'

const synthesized: Demo = {
  title:'从叶子算到根',
  intro:'同一棵分析树可以求表达式的值，也可以统计数字的个数。改一条属性规则，观察根结点。',
  controls:[
    select('综合属性',['求值','计数']),
    expression('(7+5)*(8-3)','只填 0 到 99 的非负整数'),
  ],
  presets:[sample('先乘后加','9+4*3'),sample('整数除法','(2-9)/3'),sample('重复数字','6*(6+6)',{mode:'计数'})],
  how:'数字由词法单元提供。两种规则都只读取子结点，除法向零截断。',
  build({source,mode}) {
    const root = parse(source), order = post(root), count = mode==='计数'
    const values = new Map<string,number>(), notes = new Map<string,string>()
    const field = count ? 'count' : 'val'
    const fig = (hot:string[]=[], footer='等待操作数') => tree(root,{
      hot, done:values.keys(), notes, upward:true, caption:source, footer,
    })
    const frames:Frame[] = [step('选定属性 '+field,
      count?'每个数字贡献 1。每个运算结点都把两边的计数相加。':'每片叶子接收一个整数。两侧的值都算好后，父结点才能应用自己的运算规则。',
      fig())]
    for(const n of order){
      const [l,r] = n.kids
      const a = l ? values.get(l.id)! : 0, b = r ? values.get(r.id)! : 0
      ensure(l || /^\d+$/.test(n.op),'这个实验只接收整数叶子，请把 '+n.op+' 换成 0 到 99 的数字。')
      ensure(count || n.op!=='/' || b!==0,'右侧表达式算出 0，无法做除法，请修改分母。')
      const value = !l ? (count ? 1 : +n.op) : count || n.op==='+' ? a+b
        : n.op==='-' ? a-b : n.op==='*' ? a*b : Math.trunc(a/b)
      values.set(n.id,value)
      notes.set(n.id,String(value).length>7 ? value.toExponential(1) : String(value))
      const equation = !l ? n.op+' → '+field+' = '+value
        : a+' '+(count?'+':n.op)+' ('+b+') = '+value
      frames.push(step(n===root?'根的 '+field+' = '+value:l?'合成 '+treeName(n):'读入 '+n.op,
        !l ? (count?'即使这个数字出现过，这个叶子也单独计 1。':'把词法单元的数值 '+n.op+' 交给叶子的 val。')
          : equation+'。'+(count?'运算符本身不计入数字总数。':n.op==='/'?'只保留商的整数部分。':'这一结果可以继续向上使用。'),
        fig([n.id],equation)))
    }
    return frames
  },
}

const dependencies: Demo = {
  title:'哪一个属性可以先算？',
  intro:'给数组计算结束地址。沿依赖边寻找已经具备全部输入的属性，也可以故意制造一个环。',
  controls:[
    select('就绪时优先',['左侧','右侧','循环依赖']),
    num('单个元素宽度',4,1,16,'w'), num('元素个数',5,1,99), num('首地址 p',32,0,999,'p'),
  ],
  how:'箭头从已知量指向使用它的规则。循环模式把给定的首地址换成 p = e − s。结束地址 e 指向数组末尾的下一字节。',
  build({mode,w,n,p}) {
    const cycle = mode==='循环依赖'
    const attrs = [
      {id:'w',x:12,y:22,label:'宽度',uses:[],value:+w},
      {id:'n',x:12,y:73,label:'个数',uses:[],value:+n},
      {id:'s',x:41,y:45,label:'总长',uses:['w','n'],value:+w * +n},
      {id:'p',x:65,y:18,label:'起点',uses:cycle?['s','e']:[],value:+p},
      {id:'e',x:86,y:63,label:'终点',uses:['p','s'],value:+p + +w * +n},
    ]
    const order:string[] = []
    const fig = (hot:string[]=[],blocked=false): Figure => {
      const nodes:Node[] = attrs.map(a=>({
        id:a.id,label:a.id, x:a.x, y:a.y, note:a.label+' '+(order.includes(a.id)?a.value:'?'),
        active:hot.includes(a.id),done:order.includes(a.id),
        tone:blocked && !order.includes(a.id)?'rose':undefined,
      }))
      const edges:Edge[] = attrs.flatMap(a=>a.uses.map(from=>({
        from,to:a.id,active:hot.includes(a.id),bend:cycle && (from==='p'||from==='e')?24:0,
      })))
      return {kind:'graph',nodes,edges,caption:'s = w × n    e = p + s    '+(cycle?'p = e − s':'p = '+p),
        footer:order.length ? '求值顺序  '+order.join(' → ') : '先找没有入边的结点'}
    }
    const frames = [step('展开五条属性规则',cycle?'首地址和结束地址互相等待。先试试还有哪些属性可以独立计算。':'宽度、个数和起点由外部给出。多个属性同时就绪时，可以采用不同的拓扑序。',fig())]
    while(order.length<attrs.length) {
      const ready = attrs.filter(a=>!order.includes(a.id) && a.uses.every(x=>order.includes(x)))
      if(!ready.length){
        frames.push(step('p 与 e 互相等待','剩下的两个结点都有未满足的依赖。仅凭总长无法确定两个地址，给出其中一个就能打破环。',fig(['p','e'],true)))
        break
      }
      const a = mode==='右侧' ? ready.at(-1)! : ready[0]
      order.push(a.id)
      frames.push(step(a.label+' '+a.id+' = '+a.value,
        (a.id==='s'?w+' × '+n+' = '+a.value+' 字节。':a.id==='e'?p+' + '+(+w * +n)+' 得到结束地址。':a.label+'可以直接从输入取得。')+
        (ready.length>1?'本轮可选 '+ready.map(e=>e.id).join('、')+'。':''),
        fig([a.id])))
    }
    return frames
  },
}

const dimensions: Demo = {
  title:'从内到外构造多维数组',
  intro:'声明从左往右读，类型构造器却从最内层开始套。沿着同一条递归路径来回走一次。',
  controls:[
    select('基本类型',['int','double','char']),
    input('各维长度','2 3 5','按下标出现的顺序填 1 至 4 个正整数，用空格隔开，每个不超过 32。'),
  ],
  presets:[sample('二维矩阵','3 4'),sample('字符缓冲区','16',{mode:'char'}),sample('四维数组','2 2 3 2',{mode:'double'})],
  how:'这里采用连续存储。char、int、double 分别占 1、4、8 字节。方括号中的数表示长度。',
  build({mode,source}) {
    const ds = parseInts(source,1,4,32)
    ensure(ds.every(d=>d>0),'每一维的长度都应大于 0。')
    const decl = mode+' a'+ds.map(d=>'['+d+']').join('')
    let type = mode, size = mode==='int'?4:mode==='double'?8:1
    const pending:string[] = [], frames:Frame[] = []
    const draw = (i:number, action:string) => trace([
      row('维度',ds.map(d=>'['+d+']'),i<ds.length?[i]:[]),
      row('待构造',cells(pending),pending.length?[pending.length-1]:[],'amber'),
      row('当前类型',type,[0],'teal'),
      row('字节数',String(size),[0],'violet'),
    ],decl,action)
    for(const [i,d] of ds.entries()) {
      pending.push(String(d))
      frames.push(step('进入第 '+(i+1)+' 维','把基本类型 '+mode+' 传给下一层。外层长度 '+d+' 要等内层元素的类型确定后才能使用。',draw(i,'继承属性沿递归调用向下传递')))
    }
    frames.push(step('抵达维度列表末尾','空后缀返回基本类型 '+type+'，宽度为 '+size+' 字节。接下来按相反顺序返回。',draw(ds.length,'最内层的元素类型已经确定')))
    for(let i=ds.length-1;i>=0;i--) {
      pending.pop()
      const d = ds[i], old = size
      type = 'array('+d+','+type+')'
      size *= d
      frames.push(step(i?'构造第 '+(i+1)+' 维':'总宽度 '+size+' 字节',
        '这个数组包含 '+d+' 个宽度为 '+old+' 的元素。'+(i?'新类型将成为上一层的元素类型。':'最左边的长度包在类型表达式最外层。'),
        draw(i,d+' × '+old+' = '+size+' 字节')))
    }
    return frames
  },
}

const actions: Demo = {
  title:'把输出动作放在产生式的不同位置',
  intro:'对同一棵语法树执行输出动作。在进入、经过或离开运算结点时写出符号，分别得到三种记法。',
  controls:[select('输出记法',['后缀','前缀','中缀']),expression('a+b*(c-d)')],
  presets:[sample('左结合','a-b-c'),sample('括号改变结合','a-(b-c)'),sample('运算优先级','3+4*5')],
  how:'先构造树，再按产生式安排语义动作。中缀模式为每个二元运算保留括号，以便对照树形。',
  build({source,mode}) {
    const root = parse(source)
    const output:string[] = [], done = new Set<string>()
    const caption = 'E → '+(mode==='前缀'?'{写 op} E₁ E₂':mode==='后缀'?'E₁ E₂ {写 op}':'{写 (} E₁ {写 op} E₂ {写 )}')
    const draw = (hot:string[]=[])=>tree(root,{hot,done,caption,footer:'输出  '+(output.join(' ')||'∅')})
    const frames = [step('确定动作位置','先从 '+source+' 得到语法树。叶子的动作总是写出自身，内部结点的动作时机由所选记法决定。',draw())]
    function emit(n:Expr,token:string,reason:string) {
      output.push(token)
      done.add(n.id)
      frames.push(step('写出 '+token,reason,draw([n.id])))
    }
    function walk(n:Expr) {
      const [l,r] = n.kids
      if(!l) return emit(n,n.op,'读到操作数 '+n.op+'，立即把它追加到输出序列。')
      if(mode==='前缀') emit(n,n.op,'先输出当前运算符，再依次翻译左、右操作数。')
      if(mode==='中缀') emit(n,'(','进入一个二元运算，先标出它的左边界。')
      walk(l)
      if(mode==='中缀') emit(n,n.op,'左侧翻译完毕，在两棵子树之间执行运算符的输出动作。')
      walk(r)
      if(mode==='后缀') emit(n,n.op,'两个操作数都已写出。此时输出 '+n.op+'，对应该产生式归约时的动作。')
      if(mode==='中缀') emit(n,')','当前运算的两个操作数都已经翻译完毕，闭合这一对括号。')
    }
    walk(root)
    frames.push(step(mode+'序列完成','共写出 '+output.length+' 个符号。'+(mode==='中缀'?'括号显式保留了每一级结合关系。':'这里的每个运算符都取两个操作数，凭次序就能还原树形。'),draw()))
    return frames
  },
}

const inherited: Demo = {
  title:'让类型随声明列表一路传递',
  intro:'读过一次类型关键字，后面的每个名字如何得到自己的类型？对照函数参数和预测分析栈上的动作记录。',
  controls:[
    select('实现',['递归下降','预测分析栈']),
    select('声明类型',['int','float','char'],'t'),
    input('名字列表','rate, n, cap','用逗号或空格隔开 1 至 5 个不同的名字。每个名字以小写字母开头，最多 5 个字符。'),
  ],
  presets:[sample('单个名字','x'),sample('同一声明','i j k m',{t:'float'})],
  how:'列表按右递归展开。预测分析栈的栈顶在右，@ 表示匹配标识符后立即执行的登记动作。',
  build({mode,t,source}){
    const ids = names(source,5)
    ensure(ids.every(x=>!['int','float','char'].includes(x)),'名字不能与类型关键字相同。')
    const predictive = mode==='预测分析栈', tokens = [t,...ids.flatMap((x,i)=>i?[',',x]:[x]),'$']
    const frames:Frame[] = [], env:string[] = [], stack = predictive?['$','D']:['D()']
    let cursor = 0
    const snap = (title:string,text:string,saved:string='—')=>frames.push(step(title,text,trace([
      row('输入',tokens,[cursor]),
      row(predictive?'分析栈':'调用栈',cells(stack),stack.length?[stack.length-1]:[],'violet'),
      row('传递值',saved,[0],'amber'),
      row('符号表',cells(env),env.length?[env.length-1]:[],'teal'),
    ],'D → T L      L → id @ R      R → , L | ε',predictive?'右端为栈顶，遇到 @ 立即登记名字':'L 的形参接收已经算出的类型')))
    snap('从声明 D 开始','先识别基本类型 T，才能给右边的名字列表 L 提供继承属性。')
    cursor++
    if(predictive) stack.splice(1,1,'L('+t+')')
    snap('传递类型 '+t,'类型说明符返回 '+t+'。'+(predictive?'把值保存在 L 的栈记录中。':'把值作为实参传给 L。'),t)
    for(const [i,id] of ids.entries()) {
      if(i) {
        cursor++
        if(predictive) stack.splice(-1,1,'L('+t+')')
        snap('读到逗号','剩下的列表继承同一个类型 '+t+'。已经写入的名字不受影响。',t)
      }
      if(predictive) stack.splice(-1,1,'R('+t+')','@'+t,'id')
      else stack.push('L('+t+')')
      snap('展开第 '+(i+1)+' 个名字',predictive?'按逆序压入剩余部分、动作和 id。动作在 id 匹配后到达栈顶。':'进入下一次 L 调用，形参中仍然保存 '+t+'。',t)
      cursor++
      if(predictive) stack.pop()
      snap('匹配 '+id,'标识符匹配成功，动作此时既拿到了词素，又拿到了继承类型。',id+' · '+t)
      if(predictive) stack.pop()
      env.push(id+'·'+t)
      snap('登记 '+id,'把 '+id+' 和 '+t+' 写入符号表。这个副作用必须先于下一个名字的处理。',t)
    }
    if(predictive) stack.pop()
    else stack.splice(1)
    snap('尾部推导为空','看到输入结束符，选择 R → ε。'+(predictive?'栈顶与输入都到达结束符。':'各层 L 依次返回声明分析过程。'),t)
    stack.pop()
    snap('完成 '+env.length+' 项声明','这些名字共享类型 '+t+'。登记结果保存在符号表中，即使调用或动作记录已出栈仍然有效。')
    return frames
  },
}

export const attributes: Record<string,Demo> = {
  '5.1':synthesized, '5.2':dependencies, '5.3':dimensions, '5.4':actions, '5.5':inherited,
}
