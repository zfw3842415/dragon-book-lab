import test from 'node:test'
import assert from 'node:assert/strict'
import { Diagnostic, scan, type Stage } from '../src/compiler/lexer'
import { parse, typeName } from '../src/compiler/parser'
import { children, nodeInfo, nodeLabel, treeRows, walkAST } from '../src/compiler/inspect'
import { analyze, compile, execute, replay, type Program, type Run, type Value } from '../src/compiler/ir'
import { appendixDemos } from '../src/lab/appendix'

const visible = (memory: Map<string,Value>) => new Map([...memory].filter(([key]) => !key.startsWith('%')))

function succeeds(source: string, expected: Record<string,Value>) {
  const program = compile(source)
  const run = execute(program)
  assert.equal(run.error, undefined, run.error?.message)
  assert.deepEqual(visible(run.memory), new Map(Object.entries(expected)), source)
  return {program, run}
}

function rejects(source: string, stage: Exclude<Stage,'运行'>, word?: string) {
  const result = analyze(source)
  assert.equal(result.program, null, source)
  assert.equal(result.run, null)
  const error = result.diagnostic
  assert.ok(error instanceof Diagnostic)
  assert.equal(error.stage, stage, source)
  if (word !== undefined) assert.equal(error.at.word, word, source)
  assert.ok(error.detail.length > 0)
  assert.throws(() => compile(source), (e: unknown) => e instanceof Diagnostic &&
    e.stage === stage && e.at.start === error.at.start)
  return result
}

function fault(source: string, detail: RegExp) {
  const {diagnostic,program,run} = analyze(source)
  assert.equal(diagnostic, null, source)
  assert.ok(program && run)
  assert.ok(run.error instanceof Diagnostic, source)
  assert.equal(run.error.stage, '运行')
  assert.match(run.error.detail, detail)
  const last = run.events.at(-1)!
  assert.equal(last.failure, run.error)
  assert.equal(last.next, last.pc)
  assert.equal(last.write, undefined)
  assert.deepEqual(replay(run.events, run.events.length-1), run.memory)
  return {program, run, error: run.error}
}

// Reconstruct the store independently, including array lifetimes and temporary
// values. A successful jump must land on its own label, even after a loop.
function verifyTrace(program: Program, run: Run) {
  const memory = new Map<string,Value>()
  let pc = 0
  assert.deepEqual(replay(run.events, 0), memory)
  for (const [i, ev] of run.events.entries()) {
    assert.equal(ev.pc, pc)
    const ins = program.code[pc]
    assert.ok(ins && ev.effects)
    assert.ok(program.tokens.includes(ins.at))
    assert.equal(new Set(ev.read).size, ev.read.length)
    for (const name of ev.read) assert.ok(memory.has(name), name+' in '+ins.text)
    if (ev.failure) {
      assert.equal(i, run.events.length-1)
      assert.equal(ev.next, ev.pc)
    } else if (ins.op==='goto' || (ins.op==='branch' &&
      (typeof ins.arg==='string'?memory.get(ins.arg):ins.arg))) {
      const target = program.code[ev.next]
      assert.ok(target.op==='label')
      assert.equal(target.name, ins.name)
    } else assert.equal(ev.next, pc+1)
    if (ev.reset!==undefined) {
      assert.ok(ins.op==='decl' || ins.op==='leave')
      assert.equal(ev.reset, ins.symbol.key)
      for (const key of memory.keys()) if (key.split('[')[0]===ev.reset) memory.delete(key)
    }
    if (ev.write) {
      const {key, before, value} = ev.write
      assert.equal(before, memory.get(key))
      assert.notEqual(value, undefined)
      memory.set(key, value!)
    }
    pc = ev.next
    assert.deepEqual(replay(run.events,i+1), memory)
    assert.deepEqual(replay(run.events,i+1,false), visible(memory))
  }
  if (!run.error) assert.equal(pc, program.code.length)
  assert.deepEqual(memory, run.memory)
}

test('附录 A 的九个示例和九个对照程序产生完整的预期存储结果', () => {
  const expected: Record<string,Record<string,Value>[]> = {
    'A.1': [{i:1, ready:true, 'data[1]':14}, {x:5}],
    'A.2': [{n:9}, {open:true}],
    'A.3': [{i2:5}, {x:1.5}],
    'A.4': [{x:3, sum:11}, {x:1}],
    'A.5': [{a:6, b:2, out:32}, {'a[1][2]':12, x:3}],
    'A.6': [{n:12, d:0, keep:false}, {n:12, d:3, keep:true}],
    'A.7': [{i:12}, {n:0}],
    'A.8': [{j:1, 'a[1][2]':9, out:3}, {x:-7}],
    'A.9': [{i:0, j:1, 'a[0]':7.5, 'a[1]':2.5, saved:2.5}, {n:0, sum:10}]
  }
  for (const [id, results] of Object.entries(expected)) {
    const examples = appendixDemos[id].presets!
    assert.equal(examples.length, results.length, id)
    for (const [i, example] of examples.entries()) {
      const {program,run} = succeeds(example.params.source, results[i])
      verifyTrace(program,run)
    }
  }
})

test('扫描跳过注释，保留中文名字和精确行列，EOF 仍可用作变量名', () => {
  const source = '{ /* 说明\n换行 */ int 计数2; // 注释\r\n 计数2 = 6; }'
  const ts = scan(source)
  assert.deepEqual(ts.map(t=>t.word), ['{','int','计数2',';','计数2','=','6',';','}','EOF'])
  for (const t of ts) {
    const lines = source.slice(0,t.start).split('\n')
    assert.deepEqual([t.line,t.col],[lines.length,lines.at(-1)!.length+1])
    if (t.kind!=='结束') assert.equal(source.slice(t.start,t.start+t.word.length),t.word)
  }
  assert.equal(ts.at(-1)!.start,source.length)
  assert.deepEqual(scan('if1 _x2 12. 9.75 >= <= != == && || !').map(t=>t.word),
    ['if1','_x2','12.','9.75','>=','<=','!=','==','&&','||','!','EOF'])
  succeeds(source,{'计数2':6})
  succeeds('{int EOF; int constructor; int toString; int L1; EOF=1; constructor=EOF+1; toString=constructor*3; if(true)L1=toString;}',
    {EOF:1, constructor:2, toString:6, L1:6})
})

test('单行注释在换行处终止，CRLF 只计一行，词法偏移仍对应原始输入', () => {
  for (const separator of ['\n','\r\n','\r','\u2028','\u2029']) {
    const source=['{ // variable','int x;', '/* two', 'lines */', 'x=1;', '}'].join(separator)
    const {program} = succeeds(source,{x:1})
    const uses=program.tokens.filter(t=>t.word==='x')
    assert.deepEqual(uses.map(t=>[t.line,t.col,t.start]),[[2,5,source.indexOf('x')],[5,1,source.lastIndexOf('x')]])
    const parsed=parse(program.tokens)
    assert.equal(parsed.symbols[0].at,uses[0])
  }
})

test('语法树保留左结合、单目优先级、先循环后判断的子树顺序', () => {
  const {program} = succeeds('{int i; i=20-8-2*3; do i=-i; while(false);}', {i:-6})
  const {root} = program
  assert.ok(root.kind==='block')
  assert.deepEqual(walkAST(root.items[0]).map(nodeLabel), ['i','20','8','-','2','3','*','-','='])
  assert.deepEqual(children(root.items[1]).map(nodeLabel), ['=','false'])
  const rows = treeRows(root)
  assert.equal(rows[0].end,rows.length-1)
  assert.deepEqual(rows.filter(r=>r.parent===0).map(r=>r.node),root.items)
  for (const [i,r] of rows.entries()) {
    assert.ok(nodeInfo(r.node))
    assert.equal(r.end-i+1,walkAST(r.node).length)
    if (i) {
      assert.ok(r.parent<i && i<=rows[r.parent].end)
      assert.equal(rows[r.parent].depth+1,r.depth)
    }
  }
})

test('悬空 else 归属最近的 if，while 可执行零次，do 至少一次', () => {
  succeeds('{int x; x=0; if(true) if(false) x=1; else x=2; while(false) x=1/0; do x=x+1; while(false);}', {x:3})
  succeeds('{int x; if(false){x=1/0;} else x=7; if(false) x=99; ;}',{x:7})
  succeeds('{;{};}',{})
})

test('布尔真值表在条件与赋值中一致，右支未求值时也不读取变量', () => {
  for (const a of [false,true]) for (const b of [false,true]) for (const c of [false,true]) {
    const predicate = '!a || b && !c'
    const source = '{bool a; bool b; bool c; bool keep; int n; a='+a+'; b='+b+'; c='+c+
      '; keep='+predicate+'; if ('+predicate+') n=1; else n=0;}'
    const keep = !a || b && !c
    const {run} = succeeds(source, {a,b,c,keep,n:Number(keep)})
    assert.deepEqual(run.events.flatMap(e=>e.read).filter(x=>['a','b','c'].includes(x)),
      Array(2).fill(['a',...(a?['b']:[]),...(a&&b?['c']:[])]).flat())
  }
})

test('短路确实绕过除法、越界检查、未初始化读取，静态错误仍须拒绝', () => {
  const {program,run} = succeeds(
    '{int[1] a; bool u; bool keep; keep=false && 1/0>0 || true || a[8]==1; if(!keep && u) a[0]=0;}',
    {keep:true})
  const dangerous = program.code.flatMap((op,i)=>
    op.op==='check'||op.op==='load'||op.op==='binary'&&op.operator==='/'?[i]:[])
  assert.ok(dangerous.length>=3)
  assert.ok(!run.events.some(e=>dangerous.includes(e.pc)||e.read.includes('u')))
  fault('{bool b; b=true && 1/0>0;}', /除数为零/)
  fault('{bool b; b=false || b;}', /赋值/)
  rejects('{bool b; b=true || missing;}', '语义', 'missing')
})

test('嵌套 break 只离开内层循环，并按反向声明顺序释放跨过的局部量', () => {
  const source = [
    '{int total; int i; total=0; i=0;',
    'while (i<3) {int x; x=i+1;',
    '  do {int[2] x; bool ok; x[0]=7; ok=true; {int z; z=9; break;}} while (1/0>0);',
    '  total=total+x; i=i+1;',
    '}}'
  ].join('\n')
  const {program,run} = succeeds(source,{i:3,total:6})
  const released = run.events.filter(e=>program.code[e.pc].op==='leave').map(e=>e.reset)
  assert.deepEqual(released,Array(3).fill(['z','ok','x#2','x']).flat())
  assert.deepEqual(run.events.filter(e=>e.reset&&program.code[e.pc].at.word==='break').map(e=>e.reset),
    Array(3).fill(['z','ok','x#2']).flat())
  verifyTrace(program,run)
})

test('块结束后恢复外层绑定，同名的兄弟块不会共享存储或数组元素', () => {
  const {program,run} = succeeds(
    '{int[2] a; int x; a[0]=2; {float a; a=3.75; x=a;} {int[2] a; a[0]=9; x=x+a[0];} x=x+a[0];}',
    {'a[0]':2,x:14})
  assert.deepEqual(program.symbols.map(s=>[s.key,typeName(s),s.depth,s.offset]),
    [['a','int[2]',0,0],['x','int',0,8],['a#2','float',1,12],['a#3','int[2]',1,20]])
  assert.equal(program.size,28)
  verifyTrace(program,run)
  rejects('{{int hidden;hidden=1;} hidden=2;}','语义','hidden')
})

test('循环再次进入块时，不能读取上一轮留下的局部数组元素', () => {
  const {program,run} = fault('{int i; i=0; while(true){int[1] a; if(i==0)a[0]=3; i=i+a[0];}}', /a\[0\].*赋值/)
  assert.deepEqual(visible(run.memory), new Map([['i',3]]))
  verifyTrace(program,run)
})

test('三维数组按行优先计算相对字节偏移，符号表另存数组基址', () => {
  const {program,run} = succeeds(
    '{char c; float[2][3][4] a; float v; c=2; a[1][c][3]=9.5; a[1][0][0]=1.25; v=a[1][2][3];}',
    {c:2,'a[1][2][3]':9.5,'a[1][0][0]':1.25,v:9.5})
  assert.deepEqual(program.symbols.map(s=>[s.name,s.offset,s.width]),[['c',0,1],['a',1,192],['v',193,8]])
  const offsets = run.events.flatMap(e=>{
    const ins=program.code[e.pc]
    if ((ins.op!=='store'&&ins.op!=='load')||ins.offset===undefined) return []
    return [typeof ins.offset==='string'?run.memory.get(ins.offset):ins.offset]
  })
  assert.deepEqual(offsets,[184,96,184])
  assert.deepEqual(program.code.flatMap(o=>o.op==='check'?[o.limit]:[]),[2,3,4,2,3,4,2,3,4])
  verifyTrace(program,run)
})

test('同一条寻址指令在循环中正序写满数组、逆序读回，每步使用当时的偏移', () => {
  const {program,run}=succeeds([
    '{int[2][3] a; int i; int j; int sum;',
    'i=0; while(i<2){ j=0; while(j<3){ a[i][j]=10*i+j; j=j+1; } i=i+1; }',
    'sum=0; do { i=i-1; j=3; do { j=j-1; sum=sum+a[i][j]; } while(j>0); } while(i>0);',
    '}'
  ].join('\n'), {i:0,j:0,sum:36,'a[0][0]':0,'a[0][1]':1,'a[0][2]':2,'a[1][0]':10,'a[1][1]':11,'a[1][2]':12})
  const addresses=run.events.flatMap((ev,i)=>{
    const ins=program.code[ev.pc]
    if ((ins.op!=='store'&&ins.op!=='load') || ins.offset===undefined) return []
    assert.equal(typeof ins.offset,'string')
    return [replay(run.events,i).get(String(ins.offset))]
  })
  assert.deepEqual(addresses,[0,4,8,12,16,20,20,16,12,8,4,0])
  verifyTrace(program,run)
})

test('分别检查下标各维，错误下标不会写到相邻行或继续执行右侧除法', () => {
  for (const [indices,which] of [['[-1][0]',1],['[2][0]',1],['[0][3]',2],['[1][-1]',2]] as const) {
    const {program,run} = fault('{int[2][3] a; a[1][0]=11; a'+indices+'=1/0;}',new RegExp('第 '+which+' 维.*越界'))
    assert.deepEqual(visible(run.memory),new Map([['a[1][0]',11]]))
    assert.equal(program.code[run.events.at(-1)!.pc].op,'check')
  }
  const {run} = fault('{int[3] a; int x; x=7; x=a[3];}', /越界/)
  assert.equal(run.memory.get('x'),7)
})

test('一字节元素、最大合法稀疏数组与维数上限', () => {
  succeeds('{bool[2][2] b; char[2][3] c; int x; b[0][1]=false; b[1][0]=true; c[1][2]=255; if (b[1][0]) x=c[1][2];}',
    {'b[0][1]':false,'b[1][0]':true,'c[1][2]':255,x:255})
  const {program,run} = succeeds('{int[1000][250000] a; a[999][249999]=42;}',{'a[999][249999]':42})
  assert.equal(program.size,1_000_000_000)
  assert.ok([...run.memory.values()].includes(999_999_996))
  succeeds('{char'+'[1]'.repeat(12)+' a; a'+'[0]'.repeat(12)+'=255;}',{['a'+'[0]'.repeat(12)]:255})
  rejects('{int[1000][250001] a;}','语义')
  rejects('{char'+'[1]'.repeat(13)+' a;}','语义')
  rejects('{bool[1000001] a;}','语义','1000001')
  rejects('{int[0] a;}','语义','0')
})

test('类型转换在 IR 中可见，窄化朝零截断，char 保持 0 到 255', () => {
  const {program} = succeeds('{char a; int i; float f; int t; a=65; i=-a; f=i+0.75; t=f;}',
    {a:65,i:-65,f:-64.25,t:-64})
  assert.deepEqual(program.code.flatMap(ins=>ins.op==='cast'?[ins.type]:[]),['char','float','int'])
  for (const value of ['-1','256']) fault('{char c; c='+value+';}', /char.*255/)
  succeeds('{int x; int y; float z; x=-1/3; y=5/2; z=5/2.0;}', {x:0, y:2, z:2.5})
})

test('安全整数边界、不同符号的整数除法及算术溢出', () => {
  for (const x of [0,1,-7,123456789,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER])
    for (const y of [-1001,-2,1,3,7]) {
      succeeds('{int q; q='+x+'/'+y+';}', {q:Number(BigInt(x)/BigInt(y))})
    }
  rejects('{int x; x=9007199254740992;}','词法')
  for (const expr of ['9007199254740991+1','-9007199254740991-1','9007199254740991*2']) {
    fault('{int x; x='+expr+';}',/范围/)
  }
  const big='1'+'0'.repeat(200)+'.0'
  fault('{float x; x='+big+'*'+big+';}',/范围/)
  fault('{float x; x=2.0/0.0;}',/除数为零/)
})

test('错误分阶段定位，出错前已识别的单元与符号可供查看', () => {
  const lexical = rejects('{\n int x; // 注释\n x=@; }','词法','@')
  assert.deepEqual([lexical.diagnostic!.at.line,lexical.diagnostic!.at.col],[3,4])
  assert.deepEqual(lexical.tokens.map(t=>t.word),['{','int','x',';','x','='])
  const semantic = rejects('{int x;\n bool ready;\n x=bad; }','语义','bad')
  assert.deepEqual(semantic.symbols.map(s=>s.name),['x','ready'])
  assert.deepEqual([semantic.diagnostic!.at.line,semantic.diagnostic!.at.col],[3,4])
  const cases: [string,Exclude<Stage,'运行'>,string][] = [
    ['{ /* open','词法','/'], ['{true & false;}','词法','&'], ['{a|b;}','词法','|'],
    ['{int x; x=1}','语法','}'], ['{int x;','语法','EOF'], ['{}{}','语法','{'],
    ['{int x=1;}','语法','='], ['{int a[3];}','语法','['], ['{int[-1] a;}','语法','-'],
    ['{; int x;}','语法','int'], ['{else ;}','语法','else'], ['{bool b; b=1<2<3;}','语法','<'],
    ['{int x; float x;}','语义','x'], ['{break;}','语义','break'], ['{if(1);}','语义','1'],
    ['{int[2] x; x=1;}','语义','x'], ['{int x; x[0]=1;}','语义','x'],
    ['{int[2] x; x[0.5]=1;}','语义','0.5'], ['{int[2] x; x[true]=1;}','语义','true'],
    ['{bool b; b=1;}','语义','b'], ['{int i; i=false;}','语义','i'],
    ['{bool b; b=1==1.0;}','语义','=='], ['{bool b; b=true<false;}','语义','<'],
    ['{int i; i=true+2;}','语义','+'], ['{bool b; b=!1;}','语义','!'],
    ['{int i; i=-false;}','语义','-'], ['{bool b; b=1&&true;}','语义','&&']
  ]
  for (const [source,stage,word] of cases) rejects(source,stage,word)
})

test('未赋值标量的错误指向被读取的名字', () => {
  for (const source of [
    '{int x; int y; x=y;}','{int x; int y; x=1; x=x+y;}','{float x; int y; x=y;}',
    '{int y; y=1; {int y; int x; x=-y;}}','{bool y; if(y);}', '{int[2] x; int y; x[y]=0;}'
  ]) {
    const {error}=fault(source,/y.*赋值/)
    assert.equal(error.at.start,source.lastIndexOf('y'))
  }
})

test('反复执行、修改回放结果和倒序查看不会改变后续事件', () => {
  const {program,run} = succeeds('{int n; n=0; do { n=n+1; } while(n<4); n=n+n;}',{n:8})
  verifyTrace(program,run)
  const snapshot = structuredClone(run.events)
  for (let i=run.events.length;i>=0;i--) {
    const memory = replay(run.events,i)
    memory.clear()
    assert.deepEqual(replay(run.events,i),replay(snapshot,i))
  }
  assert.deepEqual(run.events,snapshot)
  assert.deepEqual(execute(program),run)
})

test('步数上限只计算实际执行的指令，最后一条事件单独记录停止原因', () => {
  const finite=compile('{int x; x=1;}')
  assert.equal(execute(finite,2).error,undefined)
  assert.equal(execute(finite,1).memory.has('x'),false)
  const infinite=compile('{while(true);}')
  for (const [budget,limit] of [[undefined,3000],[NaN,3000],[Infinity,5000],[5001,5000],[7.9,7],[-3,1],[0,1],[.25,1]] as const) {
    const run=execute(infinite,budget)
    assert.equal(run.events.length,limit+1,'budget='+budget)
    assert.equal(run.events.at(-1)!.failure,run.error)
    assert.ok(run.error?.detail.includes(String(limit)))
    assert.equal(run.events.at(-1)!.pc,run.events.at(-1)!.next)
  }
})

test('字符数与单元数上限包含边界，过深嵌套给教学诊断而非宿主堆栈错误', () => {
  const full='{'+' '.repeat(11998)+'}'
  assert.equal(compile(full).code.length,0)
  rejects(full+' ','词法')
  for (const source of [
    '{int x; x='+'('.repeat(500)+'1'+')'.repeat(500)+';}',
    '{bool x; x='+'!'.repeat(500)+'false;}',
    '{'+'if(true)'.repeat(500)+';}',
    '{'.repeat(500)+'}'.repeat(500)
  ]) rejects(source,'语法')
  for (const [type,atom,op,expected] of [['int','1','+',1246],['bool','true','&&',true]] as const) {
    const source='{'+type+' x; x='+Array(1246).fill(atom).join(op)+';;}'
    const {program}=succeeds(source,{x:expected})
    assert.equal(program.tokens.length,2501) // 2500 user tokens plus EOF
    assert.equal(treeRows(program.root).length,walkAST(program.root).length)
    rejects(source.replace(';;}',';;;}'),'词法')
  }
})
