import test from 'node:test'
import assert from 'node:assert/strict'
import { frontDemos } from '../src/lab/front'
import { defaults, type Values } from '../src/lab/model'
import { compileExpression, expressionView, grouped, parse, post, valueRoute } from '../src/lab/front/expression'

const run=(id:string,values:Values={})=>frontDemos[id].build(values)
function transfers(id:string,source:string){
  return run(id,{source}).map(f=>{
    const view=expressionView(f.fig)
    assert.ok(view?.kind==='transfer')
    return view
  })
}

test('每个阶段保留原图、位置记录和可序列化的数据',()=>{
  for(const id of ['1.2','2.1','2.2','2.3','2.5','2.8']){
    const demo=frontDemos[id]
    for(const preset of [defaults(demo),...demo.presets!.map(p=>p.params)]){
      const modes=demo.controls?.find(c=>c.key==='mode')?.values??['']
      for(const mode of modes){
        const values={...preset,mode}
        const frames=run(id,values)
        assert.deepEqual(frames,run(id,values))
        assert.doesNotThrow(()=>JSON.stringify(frames))
        for(const f of frames){
          assert.ok(f.fig.kind==='trace'||f.fig.kind==='graph')
          assert.ok(f.fig.caption&&f.fig.footer)
          assert.ok(expressionView(f.fig)?.tokens.length)
        }
      }
    }
  }
})

test('同名的各次出现和括号拥有独立的位置，栈和输出不会重复持有同一符号',()=>{
  for(const source of ['x*x+x*x','(a+b)*(a+b)','a + b * (c-2)','(((007)))','9-4-2','x-(y-z)','a/b/c+d*(e-f)','(((((((((((x)))))))))))']){
    const {tree,tokens}=parse(source)
    const order=post(tree).map(n=>n.pos)
    for(const id of ['2.1','2.5']){
      const snapshots=transfers(id,source)
      let read=0, emitted:number[]=[]
      for(const s of snapshots){
        assert.ok(s.at>=read&&s.at<=read+1)
        const pending=s.calls?.flatMap(c=>c.pending===undefined?[]:[c.pending])??[]
        assert.equal(new Set(s.calls?.map(c=>c.id)).size,s.calls?.length??0)
        const live=[...pending,...s.stacked,...s.emitted]
        assert.equal(new Set(live).size,live.length)
        assert.ok(live.every(pos=>pos>=0&&pos<s.at))
        for(let i=0;i<s.at;i++)
          if(!'()'.includes(tokens[i])) assert.ok(live.includes(i),id+' '+source+' 遗失了第 '+i+' 个词素')
        assert.deepEqual(s.emitted.slice(0,emitted.length),emitted)
        assert.deepEqual(s.emitted,order.slice(0,s.emitted.length))
        read=s.at
        emitted=s.emitted
      }
      assert.equal(read,tokens.length)
      assert.deepEqual(emitted,order)
      assert.deepEqual(snapshots.at(-1)!.stacked,[])
    }
  }
})

test('递归下降中的运算符由实际调用帧持有，返回后按分组次序输出',()=>{
  const s=transfers('2.5','a-(b-c)')
  const nested=s.find(t=>t.calls?.some(c=>c.pending===4))!
  assert.deepEqual(nested.calls!.filter(c=>c.pending!==undefined).map(c=>[c.name,c.pending]),[['E',1],['E',4]])
  assert.deepEqual(nested.emitted,[0,3])
  assert.deepEqual(s.at(-1)!.emitted,[0,3,5,4,1])
  assert.deepEqual(s.at(-1)!.calls,[])
})

test('表达式树保留结合性、分数精度和每一步的完整属性',()=>{
  assert.equal(grouped(parse('9-5-1').tree),'((9-5)-1)')
  assert.equal(grouped(parse('9-5-1','同级右结合').tree),'(9-(5-1))')
  const cases=[
    ['2.2','2+3*4','常规','14'],
    ['2.2','2+3*4','同级左结合','20'],
    ['2.2','9-5-1','同级右结合','5'],
    ['2.3','1/3+1/6','数值','1/2'],
    ['2.3','(8-9)/(3-7)','数值','1/4'],
    ['2.3','1+2*3-4/5+6','后缀串','1 2 3 * + 4 5 / - 6 +'],
    ['2.3','999*999*999*999*999*999','数值',String(999n**6n)]
  ]
  for(const [id,source,mode,result] of cases){
    const frames=run(id,{source,mode})
    const last=expressionView(frames.at(-1)!.fig)
    assert.ok(last?.kind==='evaluation')
    assert.equal(last.values[last.tree.pos],result)
    const first=expressionView(frames[0].fig)
    assert.ok(first?.kind==='evaluation')
    assert.deepEqual(first.values,{})
    const order=post(last.tree).filter(n=>id==='2.3'||n.children.length>0).map(n=>n.pos)
    assert.deepEqual(frames.slice(1,1+order.length).map(f=>{
      const s=expressionView(f.fig)
      assert.ok(s?.kind==='evaluation')
      return s.active
    }),order)
  }
  assert.throws(()=>run('2.2',{source:'1/(1-1)'}),/除以零/)
})

test('中间代码只复用完全相同的子树，引用已生成的临时名',()=>{
  const cases=[
    ['(a+b)*(a+b)','复用子式',['%1 = a + b','%2 = %1 * %1']],
    ['(a+b)*(a+b)','逐个生成',['%1 = a + b','%2 = a + b','%3 = %1 * %2']],
    ['(a-b)*(b-a)','复用子式',['%1 = a - b','%2 = b - a','%3 = %1 * %2']],
    ['x','复用子式',[]]
  ] as const
  for(const [source,mode,want] of cases){
    const frames=run('2.8',{source,mode})
    const state=expressionView(frames.at(-1)!.fig)
    assert.ok(state?.kind==='evaluation')
    assert.deepEqual(state.lines,want)
    for(const [i,f] of frames.entries()){
      const s=expressionView(f.fig)
      assert.ok(s?.kind==='evaluation')
      assert.ok(s.lines!.length<=i)
      assert.deepEqual(s.lines,want.slice(0,s.lines!.length))
    }
  }
})

test('常量折叠保留每个输入的来源，并精确映射到目标指令',()=>{
  const view=compileExpression('sum = rate * (2 + 3);','常量折叠')
  assert.deepEqual(view.before,['%1 = 2 + 3','%2 = i2r(%1)','%3 = rate * %2','sum = %3'])
  assert.deepEqual(view.after,['%1 = rate * 5.0','sum = %1'])
  assert.deepEqual(view.machine,['RMUL R1, [rate], #5.0','STORE [sum], R1'])
  assert.deepEqual(view.result.code[0].inputs,[[0],[3,5,4]])
  assert.deepEqual(valueRoute(view,3,'raw').path,['%1','%2','%3','sum'])
  assert.deepEqual(valueRoute(view,3,'optimized').path,['5.0','%1','sum'])
  assert.deepEqual(valueRoute(view,5,'target').path,['#5.0','R1','[sum]'])
  assert.deepEqual(valueRoute(view,0,'target').path,['[rate]','R1','[sum]'])
  assert.deepEqual(view.raw.code.map(c=>[c.op,c.pos]),[['+',4],['i2r',4],['*',1]])
  const negative=compileExpression('x = 1 - 007 * 2','常量折叠')
  assert.deepEqual(negative.machine,['STORE [x], #-13.0'])
  assert.deepEqual(negative.result.origins,[0,2,4,3,1])
  const large=compileExpression('x=999*999*999*999*999*999','常量折叠')
  assert.deepEqual(large.machine,['STORE [x], #'+(999n**6n)+'.0'])
  const names=compileExpression('x = x * x + 1','原样生成')
  assert.deepEqual(names.names,['x'])
  assert.deepEqual(names.before,names.after)
  assert.deepEqual(names.raw.code[0].inputs,[[0],[2]])
  assert.deepEqual(valueRoute(names,0,'target').rows,[{line:0,operand:0},{line:2,operand:0}])
  assert.deepEqual(valueRoute(names,2,'target').rows,[{line:0,operand:1},{line:2,operand:0}])
  assert.deepEqual(names.machine,['RMUL R1, [x], [x]','I2R R2, #1','RADD R3, R1, R2','STORE [x], R3'])
  const bare=compileExpression('x=y','原样生成')
  assert.deepEqual(bare.machine,['STORE [x], [y]'])
  assert.throws(()=>run('1.2',{source:'x=1/3'}),/除号/)
  assert.throws(()=>run('2.1',{source:'(2+3'}),/配对/)
  assert.throws(()=>run('2.5',{source:'a+b+c+d+e+f+g'}),/6 个/)
})
