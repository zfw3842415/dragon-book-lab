import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults} from '../src/lab/model'
import {accepts,automataBeat,construction,language,maximal,optimize,scanRules,
  type AutomataBeat,type ScanSnapshot} from '../src/lab/front/automata'
import {closure,determinize,epsilonWaves,factors,languages,move,pattern,positions,refine,
  terms,testDfa,thompson} from '../src/lab/front/regex'

const patterns=['ε','a','a?','a|a','a|ε','(a|b)*a','(a|b)*abb','(ab)+','((a|ε)*)+','ab|ba','a?bc','(a?b*)+']
const samples=['']
for(const s of samples)if(s.length<4)for(const ch of 'abc')samples.push(s+ch)

test('每个预设在每种模式下保留原表或原图，并提供可回看的动画数据',()=>{
  for(const demo of [language,accepts,construction,maximal,optimize]){
    let cases=[defaults(demo),...(demo.presets??[]).map(e=>({...defaults(demo),...e.params}))]
    for(const c of demo.controls??[])if(c.values)
      cases=cases.flatMap(v=>c.values!.map(value=>({...v,[c.key]:value})))
    for(const params of cases){
      const frames=demo.build(params)
      assert.ok(frames.length>=2)
      for(const f of frames){
        assert.ok(automataBeat(f))
        assert.ok(['graph','table','trace'].includes(f.fig.kind))
        assert.ok(f.title&&f.text)
      }
    }
  }
})

test('有界样本中的每个串均能由其子式的串实际组合出来',()=>{
  for(const source of patterns){
    const root=pattern(source)
    for(const bound of [0,1,4]){
      const sets=languages(root,bound)
      for(const [part,words] of sets)for(const word of words){
        const proof=factors(part,sets,word)
        assert.equal(proof.map(a=>a.word).join(''),word)
        assert.ok(word.length<=bound)
        if(part.kind!=='atom')for(const a of proof)assert.ok(sets.get(part.kids[a.child])!.has(a.word))
        if(part.kind==='cat')assert.deepEqual(proof.map(a=>a.child),[0,1])
        if(part.kind==='+')assert.ok(proof.length>=1)
        if(part.kind==='?')assert.ok(proof.length<=1)
      }
    }
  }
})

test('ε 波次为最短 ε 距离，闭包遇环停止，且不越过字母边',()=>{
  for(const source of patterns){
    const n=thompson(pattern(source))
    for(const seeds of [[0],[n.end],[],[0,n.end]]){
      const wave=epsilonWaves(n,seeds)
      for(const [to,layer] of wave){
        if(!layer)assert.ok(seeds.includes(to))
        else assert.ok(n.links.some(t=>t.b===to&&t.ch==='ε'&&wave.get(t.a)===layer-1))
      }
      for(const e of n.links)if(e.ch==='ε'&&wave.has(e.a))
        assert.ok(wave.get(e.b)!<=wave.get(e.a)!+1)
      assert.deepEqual([...wave.keys()].sort((a,b)=>a-b),closure(n,seeds))
    }
  }
})

test('通过 ε、字符与结束标记定位的 NFA 和 DFA 快照逐个前缀一致',()=>{
  function trace(source:string,word:string,mode:string){
    return accepts.build({source,word,mode}).map(f=>automataBeat(f) as Extract<AutomataBeat,{kind:'read'}>)
  }
  for(const source of patterns)for(const word of ['ε','','a','aba','ababa','zab']){
    const a=trace(source,word,'NFA'),d=trace(source,word,'DFA')
    assert.equal(a.length,(word==='ε'?0:word.length)+2)
    assert.ok(a.at(-1)!.done)
    for(const [i,frame] of a.entries()){
      assert.deepEqual(frame.active,d[i].active)
      assert.deepEqual(frame.active,d[i].d!.sets[d[i].q]??[])
      if(i===0||frame.done)continue
      assert.deepEqual(frame.before,a[i-1].active)
      assert.deepEqual(frame.via,move(frame.n,frame.before,word[i-1]))
      assert.deepEqual(frame.active,closure(frame.n,frame.via))
    }
  }
})

test('Thompson 的每次组合对应唯一子树，队列编号和子集展开步骤一一对应',()=>{
  for(const source of patterns){
    const beats=construction.build({source,mode:'完整过程'}).map(f=>automataBeat(f)!)
    const first=beats[0]
    assert.ok(first.kind==='piece')
    for(const [i,part] of terms(first.n.root).entries()){
      const beat=beats[i]
      assert.ok(beat.kind==='piece'&&beat.part===part)
    }
    for(const [i,b] of beats.entries())if(b.kind==='subset'){
      assert.ok(b.known>=b.old&&b.known>b.q)
      for(let to=0;to<b.known;to++){
        const jump=beats[i+to-b.q]
        assert.ok(jump.kind==='subset'&&jump.q===to)
      }
      if(b.q>=0)assert.ok(b.d.delta[b.q].every(to=>to<b.known))
    }
  }
})

test('最长匹配保留接受位置和实际回退，规则平手取 A，错误时仅跳过一位',()=>{
  const rules=['a|ab*c','b|c']
  const snapshots:ScanSnapshot[]=[]
  const tokens=scanRules(rules,'abbabc','DFA',s=>snapshots.push(s))
  assert.deepEqual(tokens.map(t=>[t.kind,t.raw]),[['A','a'],['B','b'],['B','b'],['A','abc']])
  const emit=snapshots.find(s=>s.emitted)!
  assert.equal(emit.latest,1)
  assert.equal(emit.pos,4)
  assert.deepEqual(emit.tokens,[tokens[0]])
  const nfa:ScanSnapshot[]=[]
  assert.deepEqual(scanRules(rules,'abbabc','NFA',s=>nfa.push(s)),tokens)
  assert.deepEqual(nfa.map(s=>s.sets),snapshots.map(s=>s.sets))
  for(const mode of ['NFA','DFA']){
    assert.equal(scanRules(['ab','a(a|b)*'],'ab',mode)[0].kind,'A')
    assert.equal(scanRules(['ab','a(a|b)*'],'abba',mode)[0].kind,'B')
    assert.deepEqual(scanRules(['ab','c'],'ac',mode).map(m=>m.kind),['错误','B'])
    assert.throws(()=>scanRules(['a*','b'],'b',mode),/不得匹配空串/)
  }
})

test('位置法、子集构造和最小化，与独立枚举的所有长度不超过 4 的串一致',()=>{
  for(const source of patterns){
    const root=pattern(source),set=languages(root,4).get(root)!
    const d=determinize(thompson(root)),pos=positions(root),{min,rounds}=refine(d)
    assert.deepEqual(pos.follow.at(-1),[])
    assert.deepEqual(pos.dfa.sets[0],pos.info.get(pos.root)!.first)
    for(const word of samples)for(const machine of [d,pos.dfa,min])
      assert.equal(testDfa(machine,word),set.has(word),source+' / '+word)
    rounds.forEach((blocks,i)=>{
      assert.deepEqual(blocks.flat().sort((a,b)=>a-b),[...d.sets.keys()])
      if(i)assert.ok(blocks.length>rounds[i-1].length)
    })
    for(const part of min.sets){
      const sig=(q:number)=>d.delta[q].map(to=>min.sets.findIndex(xs=>xs.includes(to)))
      for(const q of part){
        assert.equal(d.accept[q],d.accept[part[0]])
        assert.deepEqual(sig(q),sig(part[0]))
      }
    }
  }
})
