import {
  ensure, input, num, row, select, step, type Demo, type Edge, type Figure,
  type Frame, type Node, type Tone,
} from '../model'
import { align, sample } from './shared'

type Slot = Extract<Figure,{kind:'memory'}>['slots'][number]

const lifetime:Demo = {
  title:'过程返回后，地址还有效吗？',
  intro:'make 创建缓冲区并把地址交给 main。选一种存储区域，追踪指针和它指向的字节各自的生存期。',
  controls:[
    select('缓冲区位置',['堆区','栈区','静态区']),
    num('缓冲区字节数',24,8,80),
  ],
  how:'地址 0 到 255，按字节编址。代码和普通静态数据各 24 字节，每个基本栈帧 24 字节。示例堆由程序显式释放。',
  build({mode,n}){
    const heap=mode==='堆区', local=mode==='栈区', size=+n
    const low = 48 + (!heap && !local ? size:0)
    const frame = 24 + (local?size:0), address=local?232-frame:48
    function draw(inMake:boolean,allocated:boolean,returned:boolean,freed=false):Figure {
      const floor=232-(inMake?frame:0), top=low+(heap&&allocated?size:0)
      const slots:Slot[]=[
        {label:'代码',tone:'gray',length:24},
        {label:'静态',tone:'violet',length:24},
      ]
      const buffer:Slot={label:'buf',tone:'teal',length:size,hot:true}
      if((!heap&&!local)||(heap&&allocated)) slots.push(buffer)
      slots.push({label:'空闲',tone:'gray',length:floor-top})
      if(inMake) {
        if(local) slots.push(buffer)
        slots.push({label:'make',tone:'blue',length:24,hot:true})
      }
      slots.push({label:'main',tone:'blue',length:24,hot:returned})
      return {kind:'memory',title:'低地址 0    堆向右增长    栈向左增长    255 高地址',slots,side:[
        row('边界',['堆顶 '+top,'栈顶 '+floor]),
        row('返回地址值',returned?(freed?'已清空':String(address)):'尚未返回',returned?[0]:[],'violet'),
        row('缓冲区',freed?'已释放':local&&returned?'生存期已结束':local&&!inMake||heap&&!allocated?'尚未建立':'['+address+', '+(address+size)+')',[0],local&&returned?'rose':'teal'),
      ],footer:'中间连续空闲 '+(floor-top)+' 字节'}
    }
    const frames = [
      step('进入 main','栈保存 main 的活动记录。'+(!heap&&!local?'静态缓冲区在进程启动时已经占据固定区间。':'代码区和静态区的大小已经固定。'),draw(false,false,false)),
      step('调用 make','保存调用信息，栈顶下移 '+frame+' 字节。'+(local?'局部数组的空间随帧一起分配。':'make 帧中可用局部指针引用别处的对象。'),draw(true,false,false)),
      step('得到缓冲区地址 '+address,heap?'从堆顶取得 '+size+' 字节。帧中的局部变量只保存指向这个对象的地址。':local?'取出当前活动记录内数组的起始地址。':'取得固定的静态对象地址。再次调用将使用同一块缓冲区。',draw(true,heap,false)),
      step('弹出 make 的活动记录',local?'返回值仍表示原先那段地址，但缓冲区已经失效。此时解引用会访问已结束生存期的对象。':'main 保存了地址 '+address+'。make 的局部指针离开栈，缓冲区仍然有效。',draw(false,heap,true)),
    ]
    if(heap) frames.push(step('由 main 释放对象','使用完毕后交还这块堆空间并清空保存的指针。回收堆对象与过程退栈发生在不同时刻。',draw(false,false,true,true)))
    return frames
  },
}

const recursion:Demo = {
  title:'逐帧展开一次递归',
  intro:'每个调用都保存自己的 n 和待完成的运算。到达基例后，从最深的帧开始依次返回。',
  controls:[select('函数',['阶乘','累加']),num('参数 n',4,0,6)],
  how:'栈向低地址增长，每帧占 16 字节。阶乘的基例 f(0) = 1，累加的基例 f(0) = 0。',
  build({mode,n}){
    const multiply = mode==='阶乘', op=multiply?'×':'+', initial=multiply?1:0
    const stack:number[]=[], frames:Frame[]=[]
    let result=initial
    const draw = (pending:string,returned:string):Figure=>{
      const sp = 1024-16*stack.length
      return {kind:'memory',vertical:true,title:'栈顶 '+sp+'    每帧 16 字节',slots:[
        ...stack.slice().reverse().map((k,i):Slot=>({label:'f('+k+')  @'+(sp+16*i),hot:i===0,tone:'blue'})),
        {label:'main  @1024',tone:'violet',hot:!stack.length},
      ],side:[
        row('帧数',String(stack.length)),
        row('待计算',pending,[0],'amber'),
        row('返回值',returned,[0],'teal'),
      ],footer:'f(n) = n '+op+' f(n−1)    f(0) = '+initial}
    }
    for(let i=+n;i>=0;i--){
      stack.push(i)
      frames.push(step('压入 f('+i+')','分配独立的参数槽，保存 n = '+i+'。'+(i?'当前帧等待下一层调用，控制链指回前一帧。':'到达基例，不再发起新调用。'),
        draw(i?i+' '+op+' f('+(i-1)+')':'基例 '+initial,'—')))
    }
    frames.push(step('基例返回 '+initial,'现在有 '+stack.length+' 个 f 的活动记录。最深一层先把返回值交给调用者。',draw('f(0) = '+initial,String(initial))))
    while(stack.length) {
      const k=stack.pop()!
      const old=result
      if(k) result=multiply?k*old:k+old
      const eq=k?k+' '+op+' '+old+' = '+result:'f(0) = '+result
      frames.push(step('弹出 f('+k+')，返回 '+result,eq+'。'+(stack.length?'栈顶恢复到上一帧，继续使用该帧保存的参数。':'main 收到最终结果，递归占用的所有栈空间都已交还。'),
        draw(stack.length?stack.at(-1)+' '+op+' '+result:'计算结束',String(result))))
    }
    return frames
  },
}

const chains: Demo = {
  title:'沿访问链寻找外层的 x',
  intro:'P 中声明 Q 和 R，Q 中声明 S。调用路径是 P → Q → S → R，R 读到的是谁的 x？',
  controls:[
    select('查找方式',['访问链','显示表','控制链对照']),
    num('P 的 x',7,-99,99,'p'),num('Q 的 x',20,-99,99,'q'),
  ],
  how:'静态作用域按程序的嵌套关系绑定名字。控制链对照会故意按调用者找名字，展示动态作用域会得到什么。',
  build({mode,p,q}) {
    const dynamic=mode==='控制链对照', display=mode==='显示表'
    const nodes:Node[]=[
      {id:'P',label:'P',x:13,y:44,note:'x = '+p},
      {id:'Q',label:'Q',x:42,y:16,note:'x = '+q},
      {id:'S',label:'S',x:83,y:16,note:'Q 内部'},
      {id:'R',label:'R',x:62,y:78,note:'读取 x'},
    ]
    const lexical:Edge[]=[{from:'Q',to:'P'},{from:'S',to:'Q'},{from:'R',to:'P'}]
    const callers:Edge[]=[{from:'Q',to:'P'},{from:'S',to:'Q'},{from:'R',to:'S'}]
    const draw=(hot:string,links:Edge[],footer:string,active?:string):Figure=>({
      kind:'graph',nodes:nodes.map(n=>({...n,active:n.id===hot,tone:n.id===hot?'teal':undefined})),
      edges:links.map(e=>({...e,active:e.from===active})),caption:'P 调用 Q，Q 调用 S，S 调用 R',footer,
    })
    const frames = [
      step('找出每个过程的词法父过程','从 R 的定义位置向外看，第一层是 P。Q 虽然有同名的 x，却没有包围 R 的定义。',draw('R',lexical,'箭头指向词法父过程','R')),
      step('把调用关系画到帧之间','R 的直接调用者是 S。返回时要恢复 S 的现场，所以 R 的控制链指向 S。',draw('R',callers,'控制链  R → S → Q → P','R')),
    ]
    if(display) {
      frames.push(step('更新第 1 层的显示表项','令 P 在第 0 层，Q 和 R 同在第 1 层。进入 R 时保存旧表项 Q，再让第 1 项指向 R。第 2 项 S 在 R 内不参与查找。',
        draw('R',lexical,'D[0] = P    D[1] = R    D[2] = S')))
      frames.push(step('取 D[0] 中的帧','编译时已经确定 x 来自第 0 层。读 D[0] 得到 P 的帧基址，再加 x 的偏移。',draw('P',lexical,'D[0] → P → x = '+p)))
    } else if(dynamic) {
      frames.push(step('先沿控制链找到 S','S 没有声明 x，按调用链再往上走一帧就到 Q。',draw('S',callers,'从调用者继续查找','R')))
      frames.push(step('动态查找得到 '+q,'Q 的 x 最先出现在调用链上。若语言采用静态作用域，这条路径就会绑定到错误的声明。',draw('Q',callers,'调用链找到 Q.x = '+q,'S')))
    } else {
      frames.push(step('跨过 S 和 Q','S 在调用 R 时顺着自己的访问链经 Q 找到 P，把 P 的帧基址作为 R 的访问链。',draw('R',lexical,'S → Q → P    R 的访问链指向 P','R')))
      frames.push(step('静态查找得到 '+p,'R 只需沿一条访问链到 P，再按编译期确定的偏移读取 x。',draw('P',lexical,'R → P → x = '+p,'R')))
    }
    frames.push(step('返回到 S','沿控制链恢复 S。'+(display?'同时把 D[1] 恢复为 Q，撤销进入 R 时的修改。':'返回路径由调用关系决定，静态作用域中 x 的绑定仍在 P。'),draw('S',callers,display?'D[0] = P    D[1] = Q    D[2] = S':'控制从 R 返回 S','R')))
    return frames
  },
}

type Block = {start:number; size:number; id?:string}
const heapManager:Demo = {
  title:'在一条堆上分配、释放和合并',
  intro:'总空闲量够用，为什么还会分配失败？用两种放置策略重放同一批请求。',
  controls:[
    select('空闲块选择',['首次适应','最佳适应']),
    input('请求序列','+24 +16 +12 +32 -A -C +12 +24','+数字 申请字节，按申请次序命名为 A、B 等。-A 释放 A。最多 14 步、8 次申请。','source',100),
    select('堆容量',['96','64','128'],'capacity'),
  ],
  presets:[
    sample('外部碎片','+24 +16 +12 +32 -A -C +12 +24'),
    sample('合并相邻块','+12 +16 +12 -A -C -B +64',{capacity:'64'}),
    sample('对齐开销','+5 +9 +15 -B +6'),
  ],
  how:'地址从 0 开始，以 4 字节对齐，忽略块头开销。首次适应选地址最低的可用块，最佳适应选最小的可用块，同大小按低地址优先。',
  build({source,mode,capacity}) {
    const ops=source.trim().toUpperCase().split(/[\s,，]+/)
    ensure(ops.length<=14 && ops.every(op=>/^(\+\d{1,3}|-[A-H])$/.test(op)),'用 +12 申请，用 -A 释放。按空格隔开，最多 14 步。')
    const blocks:Block[]=[{start:0,size:+capacity}], attempted=new Set<string>()
    const tones:Tone[]=['blue','teal','violet','amber']
    let index=0
    const draw=(title:string,highlight=-1):Figure=>{
      const free=blocks.filter(b=>!b.id)
      return {
        kind:'memory',title,slots:blocks.map(b=>({
          label:(b.id??'空')+' '+b.size,length:b.size,hot:b.start===highlight,
          tone:b.id?tones[(b.id.charCodeAt(0)-65)%tones.length]:'gray',
        })),
        side:[
          row('块首地址',blocks.map(b=>String(b.start)),blocks.flatMap((b,i)=>b.start===highlight?[i]:[])),
          row('空闲块',free.length?free.map(b=>'['+b.start+','+(b.start+b.size)+')'):['无'],[],'teal'),
        ],
        footer:'空闲总量 '+free.reduce((s,b)=>s+b.size,0)+'    最大连续块 '+Math.max(0,...free.map(b=>b.size))+' 字节',
      }
    }
    const frames=[step('从整块空闲空间开始','堆容量 '+capacity+' 字节。每次成功分配都从选中的空闲块头部切下一段。',draw(mode,0))]
    for(const [i,op] of ops.entries()) {
      const caption='第 '+(i+1)+' 步    '+op+'    '+mode
      if(op[0]==='+') {
        const bytes=+op.slice(1), size=align(bytes,4), id=String.fromCharCode(65+index++)
        ensure(index<=8&&bytes>0&&bytes<=128,'每次申请 1 至 128 字节，总共最多 8 次。')
        attempted.add(id)
        const choices=blocks.filter(b=>!b.id&&b.size>=size)
        if(mode==='最佳适应') choices.sort((a,b)=>a.size-b.size||a.start-b.start)
        if(!choices.length) {
          const total=blocks.reduce((sum,b)=>sum+(!b.id?b.size:0),0)
          frames.push(step(id+' 申请失败','需要连续 '+size+' 字节。'+(total>=size?'总空闲量有 '+total+' 字节，但被占用块隔开，形成外部碎片。':'当前空闲总量只有 '+total+' 字节。'),draw(caption)))
          continue
        }
        const block=choices[0], original=block.size
        frames.push(step('为 '+id+' 选择空闲块','申请 '+bytes+' 字节，按 4 字节对齐后需要 '+size+' 字节。'+mode+'选中从 '+block.start+' 开始的 '+original+' 字节区间。',draw(caption,block.start)))
        if(original>size) blocks.splice(blocks.indexOf(block)+1,0,{start:block.start+size,size:original-size})
        block.id=id
        block.size=size
        frames.push(step(id+' 占用 ['+block.start+', '+(block.start+size)+')',
          (original===size?'恰好用完整块。':'切分后余下 '+(original-size)+' 字节。')+(size>bytes?'块内另有 '+(size-bytes)+' 字节对齐空隙。':'请求大小无需补齐。'),draw(caption,block.start)))
      } else {
        const id=op[1]
        ensure(attempted.delete(id),'第 '+(i+1)+' 步无法释放 '+id+'，请先申请且只释放一次。')
        let pos=blocks.findIndex(b=>b.id===id)
        if(pos<0){
          frames.push(step('跳过释放 '+id,'先前的分配没有成功，当前没有对应的已分配区间。',draw(caption)))
          continue
        }
        const original=blocks[pos].size
        delete blocks[pos].id
        frames.push(step('释放 '+id,'交还 '+original+' 字节，检查它与左右空闲块在地址上是否相邻。',draw(caption,blocks[pos].start)))
        if(pos>0&&!blocks[pos-1].id) {
          blocks[pos-1].size+=blocks[pos].size
          blocks.splice(pos,1)
          pos--
        }
        if(pos+1<blocks.length&&!blocks[pos+1].id) {
          blocks[pos].size+=blocks[pos+1].size
          blocks.splice(pos+1,1)
        }
        const merged=blocks[pos]
        if(merged.size!==original) frames.push(step('合并为 '+merged.size+' 字节','地址相接的空闲区可以连成一块，后续请求能够使用更大的连续区间。',draw(caption,merged.start)))
      }
    }
    return frames
  },
}

export const storage:Record<string,Demo> = {
  '7.1':lifetime,'7.2':recursion,'7.3':chains,'7.4':heapManager,
}
