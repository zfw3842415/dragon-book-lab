import { ensure, input, num, range, row, select, step, table, trace, type Demo, type Edge, type Figure, type Frame, type Node } from '../model'
import { append, code, recent, sample, short, symbol, windowOf } from './shared'

type Token = {raw:string; pos:number; kind:string; detail:string; attr:string; rule:string; skip?:boolean}

// The illustrations need the actual scanner registers, including positions
// outside the cropped trace. Keep them alongside the original figure.
type ScopeAction = 'init'|'enter'|'exit'|'declare'|'duplicate'|'miss'|'hit'|'missing'
type BufferAction = 'load'|'sentinel'|'emit'|'eof'|'skip'|'punct'|'read'
export type ScannerState =
  | {view:'lookahead'; token?:Token}
  | {view:'tokens'; token?:Token; count:number; names:number}
  | {view:'scope'; action:ScopeAction; command:string; place:number; focus:number; name:string;
      levels:{id:number; entries:[string,string][]}[]}
  | {view:'buffers'; action:BufferAction; half:number; slot:number; starts:number[];
      begin:number; forward:number; saved:number; emitted?:string}
  | {view:'number'; action:'start'|'read'|'reject'|'return'; q:number; probe:number; accepted:number}
  | {view:'lex'; begin:number; consumed:string; targetLength:number; nameLength:number; result:string}

function illustrated(frame:Frame,scanner:ScannerState):Frame {
  const fig = {...frame.fig,scanner}
  return {...frame,fig}
}
export function scannerState(fig:Figure):ScannerState | undefined {
  return (fig as Figure & {scanner?:ScannerState}).scanner
}

export function scan(source:string) {
  ensure(source.trim(), '请写一段含有词法单元的代码。')
  const list:Token[] = [], ids:string[] = []
  const keywords = ['if','else','while','int','real','return','let']
  let i=0
  function push(raw:string, kind:string, rule:string, detail:string, attr='—', skip=false) {
    list.push({raw,pos:i,kind,rule,detail,attr,skip})
    i += raw.length
  }
  while (i < source.length) {
    ensure(list.length < 34,'请把代码缩短到 34 个词素以内，空白和注释段各算一个。')
    const tail=source.slice(i)
    const ws = tail.match(/^\s+/)?.[0]
    if (ws) {push(ws,'空白','空白串','跨过连续的空白，保留后续词素的位置信息。','—',true); continue}
    if (tail.startsWith('//') || tail.startsWith('/*')) {
      const single = tail.startsWith('//')
      const end = single ? tail.indexOf('\n') : tail.indexOf('*/',2)
      ensure(single || end>=0, '从第 ' + (i+1) + ' 个字符开始的块注释缺少 */。')
      push(tail.slice(0,end<0?undefined:single?end:end+2),'注释',single?'// 至行末':'/* … */','读到 / 后检查下一个字符。确定是注释后，整段跳过，不把内部文字当成程序。','—',true)
      continue
    }
    const name=tail.match(/^[a-zA-Z_]\w*/)?.[0]
    if (name) {
      if (keywords.includes(name)) push(name,name.toUpperCase(),'关键字','先读完整个名字，再查保留字表。' + name + ' 是保留字。')
      else {
        const known=ids.includes(name)
        if (!known) ids.push(name)
        push(name,'ID','字母或 _ 起首','扫描完整个名字 ' + short(name,12) + '。' + (known?'它已出现过，沿用同一个索引。':'它第一次出现，给名字表增加一项。'), '索引 ' + (1+ids.indexOf(name)))
      }
      continue
    }
    const number=tail.match(/^\d+/)?.[0]
    if (number) {
      push(number,'NUM','[0-9]+','把相邻的十进制数字收集为一个整数。首个非数字字符留给下次扫描。',String(BigInt(number)))
      continue
    }
    const op=tail.match(/^(<=|>=|!=|==|\+\+|--|[+\-*/=<>!(){},;])/u)?.[0]
    ensure(op,'第 ' + (i+1) + ' 个字符 “' + tail[0] + '” 不在本例的词法规则内。')
    const punct = '(){};,'.includes(op)
    const pairPossible = '<>!=+-/'.includes(op[0])
    push(op,op,punct?'界符':'运算符',punct?'把界符原样交给语法分析器。':op.length===2?
      '预读到第二个字符后能组成 ' + op + '，优先返回更长的运算符。':pairPossible?
      '没有找到能和 ' + op + ' 组成更长单元的后续字符。只取当前字符。':'当前字符单独构成一个运算符。')
  }
  ensure(list.some(t => !t.skip),'去掉注释和空白后没有词法单元，请再写一条语句。')
  return {list, ids}
}
const scanInput = (s:string) => code('待扫描代码',s,'支持英文变量名、整数、常用运算符、括号、分号、// 和 /* */ 注释。','source',100)
const scanExamples = [
  sample('关键字前缀','int if2 = 03; if (if2 >= 2) if2--;'),
  sample('跳过注释','x = a/*price*/ / 2; // end'),
  sample('预读','if (x!=0) x = x - 1;')
]

export const lookahead:Demo = {
  title:'扫描器何时多看一个字符',
  controls:[scanInput('int x = 23; /* 值 */ if(x>=9) x--;')],
  presets:scanExamples,
  how:'逐个观察识别边界。␣ 表示空格，↵ 表示换行，遇到注释时扫描器会直接跳过整段。',
  build:({source})=>{
    const {list}=scan(source)
    const frames:Frame[] = [], seen:string[] = []
    list.forEach(t=>{
      const ctx=windowOf([...source.split('').map(symbol),'$'],t.pos,t.raw.length)
      const text = short(t.raw.split('').map(symbol).join(''),20)
      if (!t.skip) seen.push(t.kind)
      frames.push(illustrated(step(t.skip?'略过'+t.kind:'返回 '+t.kind,t.detail,trace([
        row('输入窗口',ctx.cells,ctx.mark),
        row('当前词素',text,[0],t.skip?'gray':'violet'),
        row('下一字符',symbol(source[t.pos+t.raw.length]??'$'),[0],'amber'),
        row('已返回',recent(seen,8),!t.skip?[Math.min(7,seen.length-1)]:[],'teal')
      ],'从第 ' + (t.pos+1) + ' 个字符开始','输入窗口随识别位置移动')),{view:'lookahead',token:t}))
    })
    frames.push(illustrated(step('抵达输入末尾','现在返回结束标记。共交出 ' + seen.length + ' 个词法单元，跳过 ' + (list.length-seen.length) + ' 段空白或注释。',trace([
      row('最近返回',recent(seen,10)),
      row('输入结束','$',[0],'teal')
    ],'扫描完成','空白和注释不参与表达式分组')),{view:'lookahead'}))
    return frames
  }
}

export const tokenInfo:Demo = {
  title:'词素、类别与属性一一对照',
  controls:[scanInput('if (size >= 12) size = size - 2;')],
  presets:scanExamples,
  how:'逐步把扫描结果填入表中。反复使用同一个名字或给整数加前导零，观察词素和属性的变化。',
  build:({source})=>{
    const {list, ids}=scan(source), useful=list.filter(t=>!t.skip)
    const data = useful.map(t=>[String(t.pos+1), t.raw,t.rule,t.kind,t.attr])
    const stats = {view:'tokens' as const,count:useful.length,names:ids.length}
    const frames:Frame[]=[illustrated(step('先认类别，再传递属性','只看去掉注释与空白后交给语法分析器的单元。位置从源代码的第一个字符开始计算。',trace([
      row('原文',short(source.replace(/\s+/g,' '),42)),
      row('词素数',String(useful.length),[0],'blue'),
      row('不同名字',String(ids.length),[0],'teal')
    ],'词法分析接口','每次请求返回一个单元')),stats)]
    useful.forEach((t,i)=>{
      const info=t.kind==='ID'?'这里的名字表只记录拼写，确定具体声明要等到作用域分析。'
        :t.kind==='NUM'?'词素记录原写法，属性传递它表示的整数。':'类别本身就足以表达含义，不再附加属性。'
      frames.push(illustrated(step('识别 “'+short(t.raw,10)+'”',t.detail+info,table(
        ['位置','词素','模式','类别','属性'],data.slice(0,i+1),i,'词法单元序列',i===useful.length-1?'下一次请求返回输入结束标记':'已识别 ' + (i+1) + ' / ' + useful.length)),{...stats,token:t}))
    })
    return frames
  }
}

export const scope:Demo = {
  title:'从最内层开始查找名字',
  controls:[code('块程序','let x; { let y; use x; let x; use x; } use x;',
    'let x; 声明，use x; 读取。用 { } 包裹局部块，最多 4 层。','source',160)],
  presets:[sample('局部遮蔽','let p; { let p; use p; } use p;'),sample('离开作用域','{ let n; use n; } use n;'),sample('重复声明','let v; let v; { use v; }')],
  how:'声明从出现的位置开始生效。观察同一拼写在不同位置绑定到哪条声明，以及退出块时哪张表会被移除。',
  build:({source})=>{
    let rest=source.trim(), next=1, index=0, place=-1
    ensure(rest,'请写入 let 声明、use 读取或一个带花括号的块。')
    const scopes=[{id:0, names:new Map<string,string>()}]
    const frames:Frame[]=[]
    function snapshot(action:ScopeAction,title:string,text:string,op:string,hot=-1,key='') {
      const rows = scopes.slice().reverse().map(s=>{
        const active = s.id===hot
        const keys = [...s.names.keys()]
        const vals = keys.map(name=>name+'→'+s.names.get(name))
        return row(s.id===0?'全局表':'块 '+s.id,vals.length?vals:['∅'],
          !active?[]:keys.includes(key)?[keys.indexOf(key)]:vals.length?vals.map((_,i)=>i):[0],active?'teal':'gray')
      })
      rows.unshift(row('当前动作',op,[0],'blue'))
      const levels=scopes.slice().reverse().map(s=>({id:s.id,entries:[...s.names.entries()]}))
      append(frames,illustrated(step(title,text,trace(rows,'从上向下查找 · D 表示声明编号','当前可见的符号表链')),
        {view:'scope',action,command:op,place,focus:hot,name:key,levels}))
    }
    snapshot('init','建立全局表','每个块都有自己的名字表，内层表通过外层链接查找暂时缺失的名字。','进入程序')
    while (rest) {
      place=source.trimEnd().length-rest.length
      const m = rest.match(/^(?:([{}])|(let|use)\s+([a-zA-Z_]\w{0,4})\s*;)/)
      ensure(m,'无法处理 “'+short(rest,16)+'”。请使用 let x;、use x; 或花括号，名字至多 5 位。')
      rest=rest.slice(m[0].length).trimStart()
      const [,brace,op,name]=m, command=m[0].trim()
      const current=scopes[scopes.length-1]
      if (brace==='{') {
        ensure(scopes.length<4,'全局表和局部块合计最多 4 层。')
        scopes.push({id:next++,names:new Map()})
        snapshot('enter','进入新块','新表起初为空。当前表没找到的名字，还可以沿链接向外查找。',command,next-1)
      } else if (brace==='}') {
        ensure(scopes.length>1,'遇到了多余的右花括号。')
        scopes.pop()
        snapshot('exit','退出块 '+current.id,'移除这一层的表。外层原有声明仍然存在，曾被遮蔽的名字重新可见。',command)
      } else if (op==='let') {
        if (current.names.has(name)) snapshot('duplicate','同层重复声明','本例不允许在同一层再次声明 '+name+'。保留先前的 '+current.names.get(name)+'，继续检查后面的语句。',command,current.id,name)
        else {
          ensure(current.names.size<5,'每层最多演示 5 个不同的名字。')
          const shadow=scopes.slice(0,-1).some(s=>s.names.has(name))
          current.names.set(name,'D'+ ++index)
          snapshot('declare','声明 '+name,'为 '+name+' 分配 D'+index+'。'+(shadow?'它遮蔽外层同名声明，外层记录保持不变。':'只向当前表插入记录。'),command,current.id,name)
        }
      } else {
        let hit=false
        for (const scope of scopes.slice().reverse()) {
          const binding=scope.names.get(name)
          if (binding) {
            snapshot('hit',name+' 绑定到 '+binding,'第一次找到的同名声明就是这次读取的目标，查找在此停止。',command,scope.id,name)
            hit=true
            break
          }
          if (scope.id!==0) snapshot('miss','这一层没有 '+name,'继续沿外层链接查找。不会搜索已经退出的块或尚未出现的声明。',command,scope.id,name)
        }
        if (!hit) snapshot('missing','找不到声明','已查到全局表，'+name+' 仍未声明。这里报告静态语义错误。',command,0,name)
      }
    }
    ensure(scopes.length===1,'还缺少 '+(scopes.length-1)+' 个右花括号。')
    return frames
  }
}

export const buffers:Demo = {
  title:'让扫描指针跨过缓冲区边界',
  controls:[input('输入串','go total=8','字母、数字、空格和 = +，最多 24 个字符。','source',24),num('每半区字符数',4,2,8)],
  presets:[sample('跨界标识符','go total=8'),sample('恰好填满','ab+c=123'),sample('超长词素','verylongname=2',{n:'3'})],
  how:'每个半区末尾另有一个哨兵位。短读时，真实输入末尾也会被标出。按步观察换区和未完成词素的保存。',
  build:({source,n})=>{
    ensure(/^[a-zA-Z0-9 +=]+$/.test(source) && source.trim(),'请输入由英文字母、数字、空格和 = + 构成的非空串。')
    const size=+n, frames:Frame[]=[]
    ensure(Number.isInteger(size) && size>=2 && size<=8,'每半区字符数须为 2 至 8 的整数。')
    const halves=[0,1].map(()=>[...Array<string>(size).fill('·'),'◇'])
    const starts=[-1,-1]
    let offset=0, half=0, begin=0, copied=0
    const accepted:string[]=[]
    const span=(i:number)=>source.slice(begin,i)
    const frame=(action:BufferAction,title:string,text:string,at:number,pos:number)=>{
      const other=1-half
      const marks=(k:number)=>k===half?[at]:[]
      const refill=starts[half]+size>source.length?'无需再装入':'下次装入 '+(other?'B':'A')
      append(frames,illustrated(step(title,text,trace([
        row('半区 A',halves[0].slice(),marks(0),'blue'),
        row('半区 B',halves[1].slice(),marks(1),'teal'),
        row('当前词素',span(pos)||'∅',[0],'violet'),
        row('已交出',recent(accepted,6),[],'gray')
      ],'每半区 ' + size + ' 个字符位 + 1 个哨兵位','◇ 固定哨兵 · ⊣ 真正结束 · '+refill)),
        {view:'buffers',action,half,slot:at,starts:starts.slice(),begin,forward:pos,saved:Math.max(0,copied-begin),
         emitted:action==='emit'||action==='punct'?accepted.at(-1):undefined}))
    }
    function fill() {
      const first=starts[half]
      const prefix = first>=0 && first+size>Math.max(copied,begin)
      if (prefix) copied=first+size
      starts[half]=offset
      const chunk=source.slice(offset,offset+size)
      halves[half]=range(size+1).map(j=>j===size?'◇':j<chunk.length?symbol(chunk[j]):j===chunk.length?'⊣':'·')
      frame('load','装入半区 '+(half?'B':'A'),(prefix?'要覆盖的区域仍含当前词素，先把已识别的前缀另存。':'')+
        (chunk.length<size?'只读到 '+chunk.length+' 个字符，在它们之后放置真正的结束标记。':'本次恰好装满。到达固定哨兵时，仍需尝试读取下一批。'),0,offset)
    }
    fill()
    let j=0
    while (true) {
      if (j===size) {
        frame('sentinel','抵达固定哨兵','这里是半区边界。保留未完成的词素，切换到另一半区继续读取。',j,offset)
        half=1-half; j=0; fill()
        continue
      }
      const c=source[offset]
      const current=span(offset)
      const continuing = c && (current.match(/^[a-zA-Z]/)?/[a-zA-Z0-9]/.test(c):/\d/.test(c))
      if (current && !continuing) {
        accepted.push(current)
        const saved = copied>begin
        begin=offset
        frame('emit','交出 '+short(current,14),(saved?'将另存的前缀与缓冲区中剩余部分拼接。':'')+'前一个词素已完整。当前标记尚未消费，留给下一次扫描。',j,offset)
        continue
      }
      if (c===undefined) {
        frame('eof','确认输入结束','短读标记说明没有更多字符。扫描器已交出 '+accepted.length+' 个词法单元。',j,offset)
        break
      }
      const punct='=+'.includes(c), ws=c===' '
      offset++
      if (punct) accepted.push(c)
      if (punct||ws) begin=offset
      frame(ws?'skip':punct?'punct':'read',ws?'跳过空格':punct?'识别 '+c:'读入 '+c,ws?'空白在词素之外，移动词素起点。':punct?'本例只有单字符运算符，可以立即返回。':'把当前字符计入词素。还要再看一个字符，才能判定是否结束。',j,offset)
      j++
    }
    return frames
  }
}


// Accept only unsigned numbers. A dot and an exponent marker both require a following digit.
const numberEdges:[number,number,string,number?][] = [
  [0,1,'数字'],[1,1,'数字'],[1,2,'.'],[2,3,'数字'],[3,3,'数字'],
  [1,4,'e/E',155],[3,4,'e/E'],[4,5,'+/-'],[5,6,'数字'],[4,6,'数字',90],[6,6,'数字']
]
const numberFinal=[1,3,6]
export const numberDfa:Demo = {
  title:'跟着状态图识别科学计数法',
  controls:[input('数字开头的片段','12.5e-3+6','数字开头，可用小数和 e/E 指数，尾部可跟运算符或其他词素。','source',18)],
  presets:[sample('完整指数','12.5e-3+6'),sample('指数未完','20e+x'),sample('小数点后缺位','5.x')],
  how:'本例的数字不带前导正负号。小数点后和指数中都要求至少一个数字。双圈标出可接受的位置。',
  build:({source})=>{
    ensure(/^\d[a-zA-Z0-9.+*/=\s-]*$/.test(source),'请从数字开始输入，可附上小数、指数或后续的运算符。')
    const frames:Frame[]=[]
    const points=[[6,48],[19,42],[31,25],[43,42],[58,48],[74,22],[91,48]]
    let q=0, end=0, pos=0
    const draw=(action:Extract<ScannerState,{view:'number'}>['action'],title:string,text:string,from=-1,read='',at=pos)=>{
      const nodes:Node[]=points.map(([x,y],id)=>({x,y,id:String(id),label:'q'+id,active:id===q,final:numberFinal.includes(id),shape:'circle'}))
      const edges:Edge[]=numberEdges.map(([a,b,label,bend])=>({from:String(a),to:String(b),label,bend,active:a===from && b===q && label===read}))
      const context=windowOf([...source,'$'],at)
      frames.push(illustrated(step(title,text,{kind:'graph',nodes,edges,source:context.cells,cursor:context.mark,
        caption:'数字 = 0…9   ·   初态 q0   ·   双圈为终态',footer:'最近接受 ' + (source.slice(0,end)||'∅') + '    余下 ' + (source.slice(end)||'∅')}),
        {view:'number',action,q,probe:pos,accepted:end}))
    }
    draw('start','从 q0 出发','读到双圈时先记下已匹配的末尾，只要仍有可走的边，就继续尝试更长的数字。')
    while (pos < source.length) {
      const c=source[pos], k=/\d/.test(c)?'数字':/[eE]/.test(c)?'e/E':/[+-]/.test(c)?'+/-':c
      const edge=numberEdges.find(([from,,label])=>from===q && label===k)
      if (!edge) {
        draw('reject','遇到没有出边的字符','q'+q+' 无法继续读入 “'+symbol(c)+'”。停止试探，未匹配部分交给下一次扫描。')
        break
      }
      const prev=q
      q=edge[1]
      pos++
      const accept=numberFinal.includes(q)
      if (accept) end=pos
      draw('read','读 '+c+' 到 q'+q,accept?'该状态是终态。把最近接受位置更新到第 '+end+' 个字符之后。':
        q===4?'读到了指数标记，还需要可选的正负号和至少一位数字。':'还需要一位数字。本次试探暂时不能替代此前的接受记录。',prev,k,pos-1)
    }
    const last=source.slice(0,end)
    q=/[eE]/.test(last)?6:last.includes('.')?3:1
    draw('return','返回数字 '+last,(pos>end?'回退 '+(pos-end)+' 个试读字符。':'本次没有额外消耗未匹配字符。')+
      '最长数字前缀为 '+last+'，'+(end<source.length?'下次扫描从 “'+source[end]+'” 开始。':'输入也恰好结束。'),-1,'',end)
    return frames
  }
}

export const lex:Demo = {
  title:'Lex 如何在规则之间做选择',
  controls:[input('输入串','if if2 if(x)','小写字母开头的名字、数字后缀、空格和圆括号。','source',32),
    input('目标词','if','1 至 5 个小写字母。','key',5),select('规则顺序',['关键字优先','名字优先','右上下文'])],
  presets:[sample('等长竞争','if ifx if0'),sample('交换顺序','if ifx if0',{mode:'名字优先'}),sample('只看不取','go go(x) go2',{mode:'右上下文',key:'go'})],
  how:'先按匹配长度选规则，等长才看规则次序。右上下文模式要求目标词后紧跟左括号，括号参与比较但仍留在输入中。',
  build:({source,key,mode})=>{
    ensure(/^[a-z]{1,5}$/.test(key),'目标词应为 1 至 5 个小写字母。')
    ensure(/^[a-z0-9() ]+$/.test(source)&&source.trim(),'请使用小写名字、数字后缀、空格和圆括号。')
    const frames:Frame[]=[], out:string[]=[]
    const context=mode==='右上下文', first=mode!=='名字优先'
    const rule=key + (context?'/\\(':'')
    let i=0
    while (i<source.length) {
      const tail=source.slice(i)
      const segment=tail.match(/^(?:[a-z][a-z0-9]*| +|[()])/)?.[0]
      ensure(segment,'第 '+(i+1)+' 位的数字不能单独构成名字。请在它前面添加小写字母。')
      const isID=/^[a-z]/.test(segment)
      const len=tail.startsWith(key+(context?'(':'')) ? key.length + Number(context):0
      const kw = len>segment.length || (len===segment.length && first)
      const take = kw?key:segment
      const result = kw?(context?'CALL':'KEY'):isID?'ID':segment[0]===' '?'跳过':segment
      const match = windowOf([...source].map(symbol),i,Math.max(segment.length,len))
      const lines = [row('目标规则',rule+'  →  '+(len||'未匹配'),kw?[0]:[],'violet'),
        row('名字规则','[a-z][a-z0-9]*  →  '+(isID?segment.length:'未匹配'),!kw&&isID?[0]:[],'teal')]
      if (!first) lines.reverse()
      const reason = !isID?'空格由空白规则跳过，圆括号由界符规则直接返回。'
        : !len?'目标规则在此位置不匹配，把整个名字交给 ID 规则。'
        : len===segment.length?'两条规则都匹配 '+len+' 个字符，按顺序选靠前的'+(kw?'目标':'名字')+'规则。'
        : kw?'右上下文也计入匹配长度。目标规则胜出，只消费 '+key+'，左括号留给下次扫描。'
        : '名字规则匹配 '+segment.length+' 个字符，比目标规则更长。名字里的前缀不能单独成为关键字。'
      if (result!=='跳过') out.push(result)
      frames.push(illustrated(step(result==='跳过'?'跳过空白':'选择 '+result,reason,trace([
        row('输入窗口',match.cells,match.mark), ...lines,
        row('本次消费',short([...take].map(symbol).join(''),24),[0],'amber'),
        row('已返回',recent(out,8),[],'gray')
      ],'先比长度，再看规则顺序',context?'左括号属于右上下文，匹配后退回':'规则按表中从上到下的顺序排列')),
        {view:'lex',begin:i,consumed:take,targetLength:len,nameLength:isID?segment.length:0,result}))
      i+=take.length
    }
    frames.push(illustrated(step('完成本次扫描','共返回 '+out.length+' 个单元。可以交换规则顺序，找出结果中长度相同而类别改变的位置。',trace([
      row('规则',mode,[0]),row('最近返回',recent(out,10),[],'teal')
    ],'输入已耗尽','目标词 '+key)),{view:'lex',begin:i,consumed:'',targetLength:0,nameLength:0,result:''}))
    return frames
  }
}
