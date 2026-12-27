import test from 'node:test'
import assert from 'node:assert/strict'
import { middleDemos } from '../src/lab/middle'
import { defaults, type Figure, type Frame, type Values } from '../src/lab/model'

const run=(id:string,values:Values={})=>middleDemos[id].build(values)
const last=(id:string,values:Values={})=>run(id,values).at(-1)!
function figure<K extends Figure['kind']>(frame:Frame,kind:K) {
  assert.equal(frame.fig.kind,kind,frame.title)
  return frame.fig as Extract<Figure,{kind:K}>
}
const instructions=(id:string,v:Values={})=>figure(last(id,v),'table').data.map(r=>r[1])

test('33 节均可独立运行，每个预设都能切换全部选项',()=>{
  const expected=[5,9,8,11].flatMap((n,c)=>Array.from({length:n},(_,i)=>(5+c)+'.'+(1+i)))
  assert.deepEqual(Object.keys(middleDemos).sort(),expected.sort())
  for(const [id,d] of Object.entries(middleDemos)){
    assert.ok(d.controls?.length&&d.title&&d.intro&&d.how,id)
    const controls=d.controls!
    assert.equal(new Set(controls.map(c=>c.key)).size,controls.length,id)
    let cases=[defaults(d),...(d.presets??[]).map(p=>p.params)]
    for(const c of controls) {
      if(c.values) cases=cases.flatMap(params=>c.values!.map(value=>({...params,[c.key]:value})))
    }
    for(const v of cases){
      const fs=d.build(v)
      assert.ok(fs.length>=2&&fs.length<=80,id)
      assert.deepEqual(d.build(v),fs,id+' 运行可重现')
      for(const f of fs){
        const fig=f.fig
        assert.ok(f.text.trim()&&f.title.trim(),id)
        assert.doesNotMatch(JSON.stringify(f),/undefined|NaN|Infinity/,id)
        if(fig.kind==='graph'){
          const ids=new Set(fig.nodes.map(n=>n.id))
          assert.equal(ids.size,fig.nodes.length,id)
          for(const n of fig.nodes){
            assert.ok(n.x>=5&&n.x<=95&&n.y>=8&&n.y<=92,id)
            if(n.jump!=null)assert.ok(n.jump>=0&&n.jump<fs.length,id)
          }
          for(const e of fig.edges) assert.ok(ids.has(e.from)&&ids.has(e.to),id)
        }else if(fig.kind==='table'){
          assert.ok(fig.data.length&&fig.data.every(line=>line.length===fig.head.length),id)
          for(const [i,j] of fig.active??[])assert.ok(fig.data[i]?.[j]!==undefined,id)
        }else if(fig.kind==='memory') {
          assert.ok(fig.slots.length&&fig.slots.every(s=>(s.length??1)>0),id)
        }else if(fig.kind==='trace'){
          assert.ok(fig.rows.length>=2&&fig.rows.length<=5,id)
          for(const r of fig.rows)for(const j of r.mark??[])assert.ok(j>=0&&j<r.cells.length,id)
        }
      }
    }
    for(const c of controls){
      if(c.kind==='number') {
        for(const value of [c.min!,c.max!])assert.ok(d.build({[c.key]:String(value)}).length>=2,id)
        assert.throws(()=>d.build({[c.key]:String(c.max!+1)}),/整数/,id)
      } else if(c.values) assert.throws(()=>d.build({[c.key]:'无效选项'}),/选择/,id)
      else assert.throws(()=>d.build({[c.key]:'a'.repeat(1000)}),/过长/,id)
    }
  }
})

test('5 章综合属性、依赖、数组类型、输出动作和继承属性',()=>{
  assert.match(last('5.1',{source:'(2-9)/3'}).title,/val = -2$/)
  assert.match(last('5.1',{source:'7/0',mode:'计数'}).title,/count = 2$/)
  assert.match(last('5.2',{mode:'循环依赖'}).title,/等待/)
  const order=(mode:string)=>figure(last('5.2',{mode}),'graph').footer
  assert.notEqual(order('左侧'),order('右侧'))
  assert.match(last('5.3').title,/120 字节/)
  assert.equal(figure(last('5.4',{source:'a-(b-c)'}),'graph').footer,'输出  a b c - -')
  const predictive=run('5.5',{mode:'预测分析栈'})
  assert.deepEqual(figure(predictive.find(f=>f.title==='登记 rate')!,'trace').rows[1].cells,['$','R(int)'])
  assert.deepEqual(figure(predictive.at(-1)!,'trace').rows[3].cells,['rate·int','n·int','cap·int'])
})

test('6 章按值编号、地址和类型区分翻译结果',()=>{
  const saved=(source:string)=>figure(last('6.1',{mode:'允许交换',source}),'graph').footer
  assert.match(saved('(a+b)*(b+a)')!,/省去 1 次/)
  assert.match(saved('(a-b)*(b-a)')!,/省去 0 次/)
  assert.deepEqual(figure(last('6.2',{mode:'三元式'}),'table').data.at(-1),['2','*','(0)','(1)'])
  assert.equal(last('6.3').title,'记录总宽度 24 字节')
  assert.equal(last('6.3',{mode:'紧密排列'}).title,'记录总宽度 14 字节')
  assert.equal(last('6.4').title,'最终地址 1044')
  assert.equal(last('6.4',{mode:'列优先'}).title,'最终地址 1024')
  assert.match(figure(last('6.5',{source:'(i+2)*r+3'}),'graph').footer!,/2 次拓宽/)
  assert.match(last('6.5',{source:'i+b'}).text,/bool/)
  assert.match(last('6.5',{source:'q+1'}).text,/找不到 q/)
})

test('6.6–6.9 短路与回填对所有真值组合一致，分派与实参位置不依赖求值顺序',()=>{
  for(const source of ['(p || q) && !r','p && (q || !r)','!(p && q) || r','!!p || q']){
    const jump=figure(last('6.7',{source}),'table').data.flatMap(([,a,,b])=>[a,b])
    for(let mask=0;mask<8;mask++){
      const values=['p','q','r'].filter((_,i)=>mask&(1<<i)).join('')
      let ip=1
      while(!jump[ip-1].startsWith('return')){
        const m=jump[ip-1].match(/^(?:if ([pqr]) )?goto (\d+)$/)
        assert.ok(m)
        const next=m[1]&&!values.includes(m[1])?ip+1:+m[2]
        assert.ok(next>ip&&next<=jump.length)
        ip=next
      }
      const expected=jump[ip-1]==='return true'?'最终为真':'最终为假'
      for(const mode of ['短路','全部求值'])assert.equal(last('6.6',{source,values,mode}).title,expected)
    }
  }
  for(const mode of ['跳转表','二分查找','比较链']){
    assert.equal(last('6.8',{mode,source:'4 -1 2',n:'-1'}).title,'进入 L2')
    assert.equal(last('6.8',{mode,source:'4 -1 2',n:'3'}).title,'进入 D')
  }
  const order=run('6.9',{source:'mix(x,bump())',mode:'从右到左'}).filter(f=>f.title.startsWith('发送'))
  assert.deepEqual(order.map(f=>f.title),['发送 param %2','发送 param %1'])
})

test('7.1–7.4 生存期、活动记录、静态作用域与堆碎片',()=>{
  assert.match(last('7.1',{mode:'栈区'}).text,/失效/)
  assert.match(last('7.2',{n:'6'}).title,/720$/)
  assert.match(last('7.2',{mode:'累加',n:'6'}).title,/21$/)
  assert.match(run('7.3').at(-2)!.title,/7$/)
  assert.match(run('7.3',{mode:'控制链对照'}).at(-2)!.title,/20$/)
  assert.match(last('7.4').text,/外部碎片/)
  assert.match(last('7.4',{mode:'最佳适应'}).title,/F 占用/)
  const free=figure(last('7.4',{source:'+8 +16 +4 -B -A -C'}),'memory')
  assert.deepEqual(free.slots.map(s=>s.length),[96])
})

test('7.5–7.8 孤立环、转发地址、跨代写屏障和弱引用',()=>{
  assert.match(last('7.5').text,/B, C/)
  assert.match(last('7.5',{mode:'从根追踪'}).title,/释放 3/)
  const copy=run('7.6',{mode:'半空间拷贝'})
  assert.equal(copy.filter(f=>f.title.startsWith('复制 D ')).length,1)
  assert.ok(copy.some(f=>f.text.includes('转发地址找到')))
  assert.equal(figure(copy.at(-1)!,'graph').footer,'scan = free = 24')
  assert.match(last('7.6',{roots:''}).title,/回收 5/)
  assert.match(last('7.7',{mode:'漏记写入',roots:'D'}).title,/误收 \{C\}/)
  assert.match(last('7.8').text,/空值/)
  assert.match(last('7.8',{mode:'强引用'}).title,/回收 0/)
})

test('8.1–8.3 目标机器成本、回绕运算与递归返回槽',()=>{
  assert.match(last('8.1').title,/7 条/)
  assert.match(last('8.1',{mode:'寄存器机'}).title,/5 条/)
  const source='LD R0,#999\nMUL R0,R0,R0\nMUL R0,R0,R0\nST a,R0'
  const rows=figure(last('8.2',{source}),'trace').rows
  assert.equal(rows[2].cells[0],'a='+Math.imul(998001,998001))
  assert.equal(rows[3].cells[0],'6')
  assert.match(last('8.3',{mode:'静态分配'}).title,/错误返回到 208/)
  assert.match(last('8.3',{mode:'静态分配',n:'1'}).title,/返回 104/)
  assert.match(last('8.3').title,/返回 104/)
})

test('8.4 基本块的入口、顺序边、回边和后续使用',()=>{
  const flow=figure(last('8.4'),'graph')
  assert.deepEqual(flow.nodes.slice(0,-1).map(n=>n.note),['1 行','2 行','3–4 行','5 行'])
  assert.deepEqual(flow.edges.map(e=>e.from+'→'+e.to),['B1→B2','B2→B4','B2→B3','B3→B2','B4→出口'])
  const self=figure(last('8.4',{source:'i=i+1\nif i<n goto 1\nreturn i'}),'graph')
  assert.ok(self.edges.some(e=>e.from===e.to))
  const live=run('8.4',{mode:'后续使用'})
  const boundary=figure(live.find(f=>f.title.startsWith('先求'))!,'table').data
  assert.deepEqual(boundary[0],['B1','{n}','{i, n}'])
  assert.deepEqual(boundary.at(-1),['B4','{i}','{}'])
  const update=figure(live.find(f=>f.title==='逆扫 B3 第 3 行')!,'table')
  assert.match(update.data[0][3],/i→3/)
  assert.doesNotMatch(update.data[0][2],/i→3/)
})

test('8.5 基于值而不是拼写识别公共子表达式，保留出口别名',()=>{
  assert.deepEqual(instructions('8.5'),['%1 = a + b','%2 = %1 * %1','r ← %2'])
  assert.equal(instructions('8.5',{source:'p=a+b\na=a+1\nq=a+b\nr=p-q'}).length,5)
  assert.deepEqual(instructions('8.5',{source:'x=a+b\ny=x\nx=c',live:'x y'}),['%1 = a + b','x, y ← c, %1'])
  assert.deepEqual(instructions('8.5',{source:'p=0-a\nr=p*1',mode:'再做化简'}),['%1 = 0 - a','r ← %1'])
  assert.deepEqual(instructions('8.5',{live:''}),['空基本块'])
})

// Symbolically execute the rendered machine instructions. Distinct leaf symbols
// expose overwritten operands, stale aliases, and accidentally reversed SUB or DIV.
function execute(code:string[],capacity:number){
  const locations=new Map<string,string>()
  const operators:Record<string,string>={ADD:'+',SUB:'-',MUL:'*',DIV:'/'}
  function read(x:string){
    const value=locations.get(x)??(/^(?:[a-z]|#\d+)$/.test(x)?x.replace('#',''):undefined)
    assert.ok(value,'未初始化的位置 '+x+'    '+code.join(' / '))
    return value
  }
  for(const line of code){
    const [op,dst,a,b]=line.split(/,?\s+/)
    for(const x of [dst,a,b])if(x?.startsWith('R'))assert.ok(+x.slice(1)<capacity,line)
    if(op==='ST'||op==='LD')locations.set(dst,read(a))
    else {
      assert.ok(operators[op],line)
      locations.set(dst,'('+read(a)+operators[op]+read(b)+')')
    }
  }
  return read
}

test('8.6 复制共享描述符，活跃的唯一副本在覆盖前写回',()=>{
  const copy=instructions('8.6',{source:'t=a+b\nx=t',live:'t x'})
  assert.deepEqual(copy.slice(-2),['ST t, R0','ST x, R0'])
  assert.ok(instructions('8.6').some(s=>s.startsWith('ST x,')))
  assert.ok(!instructions('8.6',{regs:'3'}).some(s=>s.startsWith('ST x,')))
  let seed=391
  const pick=(s:string)=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0; return s[(seed>>>10)%s.length]}
  for(let i=0;i<100;i++){
    const expected=new Map<string,string>(),lines:string[]=[]
    const value=(s:string)=>expected.get(s)??s
    for(let j=0;j<7;j++){
      const x=pick('abcd'),a=pick('abcd12'),b=pick('abcd02'),op=pick('+-*..')
      lines.push(x+'='+a+(op==='.'?'':op+b))
      expected.set(x,op==='.'?value(a):'('+value(a)+op+value(b)+')')
    }
    const live=[...expected.keys()].join(' '),source=lines.join('\n')
    for(const regs of ['2','3','4']){
      const read=execute(instructions('8.6',{source,live,regs}),+regs)
      for(const [x,value] of expected)assert.equal(read(x),value,source)
    }
  }
})

test('8.7–8.9 窥孔规则、冲突图着色及寻址模板属性检查',()=>{
  assert.equal(last('8.7').title,'代价 12 → 7')
  assert.deepEqual(instructions('8.7',{source:'ST x,R0\nLD R1,x'}),['ST x, R0','LD R1, x'])
  assert.deepEqual(instructions('8.7',{source:'ADD R0,R0,#0'}),['空序列'])
  const cycle=figure(last('8.8'),'graph')
  const color=(id:string)=>cycle.nodes.find(n=>n.id===id)!.note
  for(const {from,to} of cycle.edges)assert.notEqual(color(from),color(to))
  assert.match(last('8.8',{source:'ab bc ca'}).title,/无法用 2 色/)
  assert.match(last('8.8',{source:'ab bc ca',regs:'3'}).title,/3 只/)
  assert.deepEqual(instructions('8.9'),['LD R0, b','LD R1, i','LD R2, 12(R0, R1, 4)'])
  assert.equal(instructions('8.9',{source:'b+15'}).length,2)
  assert.equal(instructions('8.9',{source:'b+16'}).length,3)
  assert.ok(instructions('8.9',{source:'b+i*3+8'}).some(s=>s.startsWith('MUL')))
})

function shapes(depth:number):string[]{
  if(!depth)return ['x']
  const small=shapes(depth-1)
  return ['x',...small.flatMap(a=>small.map(b=>'('+a+'-'+b+')'))]
}

test('8.10–8.11 对三层以内所有二叉树逐条执行机器码并核对操作数顺序',()=>{
  for(const shape of shapes(3)){
    let n=0
    const source=shape.replaceAll('x',()=>String.fromCharCode(97+n++))
    for(const id of ['8.10','8.11']){
      for(const regs of id==='8.10'?['2','3','4']:['1','2','3']){
        const frame=last(id,{source,regs}),fig=figure(frame,'table')
        const code=fig.data.map(r=>r[1])
        const result=fig.caption!.split(' ')[0]
        assert.equal(execute(code,+regs)(result),source,id+' '+regs+' '+source)
        if(id==='8.10'){
          const minimum=+fig.footer!.match(/根标号 (\d+)/)![1]
          assert.equal(code.some(s=>s.startsWith('ST')),minimum>+regs)
          assert.equal(code.length,2*n-1+2*code.filter(s=>s.startsWith('ST')).length)
        }
      }
    }
  }
  assert.match(figure(last('8.11'),'table').footer!,/根向量 \(6, 6, 5\)/)
  assert.equal(instructions('8.11',{regs:'1'}).length,6)
  assert.equal(instructions('8.11').length,5)
  assert.equal(instructions('8.10',{source:'a-(b*c)'})[0],'LD R0, b')
  assert.equal(instructions('8.10',{source:'(a+b)-(c+d)',regs:'3'}).length,7)
})

test('边界错误均给出中文提示，并限制帧数和输入大小',()=>{
  const invalid:[string,Values][]=[
    ['5.1',{source:'3/(1-1)'}],['5.4',{source:'a+b+c+d+e'}],['5.5',{source:'a,a'}],
    ['6.3',{source:'int a, char a'}],['6.4',{source:'4 5'}],['6.6',{source:'a & b'}],
    ['6.8',{source:'2 2'}],['6.9',{source:'f(a, g(a), g())'}],
    ['7.4',{source:'+12 -A -A'}],['7.5',{source:'AB AB'}],['7.7',{write:'BA'}],
    ['8.2',{source:'ADD R0,R2,R9'}],['8.4',{source:'goto 9'}],['8.4',{source:'if p go 1'}],
    ['8.5',{source:'r=a/b'}],['8.6',{live:'m'}],['8.8',{source:'ab ba'}],
    ['8.9',{source:'a+'}],['8.10',{source:'((((x+y)+z)+a)+b)'}],['8.11',{source:'a+(b*c'}],
  ]
  for(const [id,v] of invalid)assert.throws(()=>run(id,v),/[\u4e00-\u9fff]/,id)
})
