import test from 'node:test'
import assert from 'node:assert/strict'
import { frontDemos } from '../src/lab/front'
import { scannerState, type ScannerState } from '../src/lab/front/scanner'
import { defaults, type Values } from '../src/lab/model'

const views = {
  '2.6':'lookahead', '2.7':'scope', '3.1':'tokens', '3.2':'buffers', '3.4':'number', '3.5':'lex'
} as const
function run<K extends keyof typeof views>(id:K, values:Values={}) {
  return frontDemos[id].build(values).map(({fig})=>{
    const state=scannerState(fig)
    assert.ok(state&&state.view===views[id],id)
    return {fig,s:state as Extract<ScannerState,{view:typeof views[K]}>}
  })
}

test('scanner metadata is reproducible for all six lessons and presets',()=>{
  for (const id of Object.keys(views) as (keyof typeof views)[]) {
    const demo=frontDemos[id]
    for (const values of [defaults(demo),...(demo.presets??[]).map(p=>p.params)]) {
      const frames=run(id,values)
      assert.deepEqual(run(id,values),frames)
      assert.ok(frames.length>=2&&frames.length<=80)
      for (const {fig} of frames) {
        if (fig.kind==='trace') for (const row of fig.rows) {
          for (const i of row.mark??[]) assert.ok(i>=0&&i<row.cells.length)
        }
      }
    }
  }
})

test('each buffer transfer preserves unread characters, unfinished tokens and both sentinels',()=>{
  const cases=['go total=8','x+name+7','ab+c=123','a','ab   2+++f','=','verylongname=2',
    'abcdef0123456789abcdefgh','x=1234567890123456789+a','  a1   9n=3  ']
  for (let size=2;size<=8;size++) for (const source of cases) {
    const states=run('3.2',{source,n:String(size)})
    let offset=0,loads=0,marks=0
    const output:string[]=[]
    for (const {s,fig} of states) {
      assert.equal(fig.kind,'trace')
      const {half,starts,slot,begin,forward,saved,action}=s
      if (action==='load') {
        assert.equal(half,loads++%2)
        assert.equal(slot,0)
        assert.equal(starts[half],offset)
      } else if (action==='sentinel') {
        assert.equal(slot,size)
        assert.equal(starts[half]+slot,offset)
        marks++
      } else if (['read','skip','punct'].includes(action)) {
        assert.equal(starts[half]+slot,offset++)
      } else {
        assert.equal(starts[half]+slot,offset)
      }
      assert.equal(forward,offset)
      assert.ok(begin>=0&&begin+saved<=forward)
      assert.equal(fig.rows[2].cells[0],source.slice(begin,forward)||'∅')
      assert.deepEqual(fig.rows[half].mark,[slot])
      starts.forEach((start,i)=>{
        const cells=fig.rows[i].cells
        assert.equal(cells[size],'◇')
        for (let j=0;j<size;j++) {
          const at=start+j
          assert.equal(cells[j],start<0||at>source.length?'·':at===source.length?'⊣':source[at]===' '?'␣':source[at])
        }
      })
      for(let i=begin;i<forward;i++) {
        const inMemory=starts.some(st=>st>=0&&i>=st&&i<st+size)
        assert.equal(inMemory,i>=begin+saved,'only overwritten characters need a saved copy')
      }
      if (s.emitted) {
        output.push(s.emitted)
        assert.equal(begin,forward)
        assert.equal(saved,0)
      }
    }
    assert.equal(states.at(-1)!.s.action,'eof')
    assert.equal(marks,Math.floor(source.length/size))
    assert.equal(loads,marks+1)
    assert.equal(offset,source.length)
    assert.deepEqual(output,source.match(/[A-Za-z][A-Za-z0-9]*|[0-9]+|[+=]/g))
  }
})

test('a full final block requires another load; short reads carry their own true EOF',()=>{
  const full=run('3.2',{source:'ab+c=123',n:'4'})
  const penultimate=full.at(-2)!.s
  assert.equal(penultimate.emitted,'123')
  assert.deepEqual(penultimate.starts,[8,4])
  assert.equal(penultimate.slot,0)
  assert.equal(run('3.2',{source:'abc',n:'4'}).at(-1)!.s.slot,3)
  const long=run('3.2',{source:'verylongname=2',n:'3'})
  assert.deepEqual(long.filter(({s})=>s.action==='load').map(({s})=>s.saved),[0,0,3,6,9])
  assert.throws(()=>run('3.2',{n:'0'}))
})

test('lookahead and token table agree on exact spellings, source positions, skipping and attributes',()=>{
  const source='if if2/*🧭*/<=003; // note\nif2++;'
  const all=run('2.6',{source}).flatMap(({s})=>s.token?[s.token]:[])
  assert.equal(all.map(t=>t.raw).join(''),source)
  for (const t of all) assert.equal(source.slice(t.pos,t.pos+t.raw.length),t.raw)
  const tokens=run('3.1',{source})
  assert.equal(tokens[0].s.names,1)
  assert.deepEqual(tokens.slice(1).map(({s})=>s.token),all.filter(t=>!t.skip))
  assert.deepEqual(tokens.slice(1).map(({s})=>s.token!.kind),['IF','ID','<=','NUM',';','ID','++',';'])
  assert.equal(tokens[4].s.token!.attr,'3')
  assert.equal(tokens[2].s.token!.attr,tokens[6].s.token!.attr)
  for(const {s,fig} of tokens.slice(1)) {
    assert.equal(fig.kind,'table')
    const t=s.token!
    assert.deepEqual(fig.data.at(-1),[String(t.pos+1),t.raw,t.rule,t.kind,t.attr])
  }
})

test('number recognition follows real edges and retreats to the last accepting state',()=>{
  for (const [source,lexeme,probe,state] of [
    ['12.5e-3+6','12.5e-3',7,6],['20e+x','20',4,1],['5.x','5',2,1],
    ['123.4e-','123.4',7,3],['89E2','89E2',4,6],['2.','2',2,1],
  ] as const) {
    const steps=run('3.4',{source})
    steps.forEach(({s,fig},i)=>{
      assert.equal(fig.kind,'graph')
      assert.ok(fig.nodes[s.q].active)
      if (s.action==='read') {
        const edge=fig.edges.find(e=>e.active)
        assert.ok(edge)
        assert.equal(edge.from,String(steps[i-1].s.q))
        assert.equal(edge.to,String(s.q))
        assert.equal(s.probe,steps[i-1].s.probe+1)
        assert.equal(s.accepted,fig.nodes[s.q].final?s.probe:steps[i-1].s.accepted)
      }
    })
    const last=steps.at(-1)!.s
    assert.equal(last.action,'return')
    assert.equal(last.q,state)
    assert.equal(last.probe,probe)
    assert.equal(source.slice(0,last.accepted),lexeme)
  }
})

test('Lex compares lengths before priorities and gives right context back',()=>{
  const source='if if2 if(x)'
  for(const mode of ['关键字优先','名字优先','右上下文']) {
    const states=run('3.5',{source,mode}).map(({s})=>s)
    assert.equal(states.map(s=>s.consumed).join(''),source)
    assert.equal(states[0].result,mode==='关键字优先'?'KEY':'ID')
    assert.equal(states[2].result,'ID')
    assert.equal(states[2].nameLength,3)
    assert.equal(states[2].targetLength,mode==='右上下文'?0:2)
    if (mode==='右上下文') {
      assert.equal(states[4].result,'CALL')
      assert.equal(states[4].targetLength,3)
      assert.equal(states[4].consumed,'if')
      assert.equal(states[5].consumed,'(')
      assert.equal(states[5].begin,states[4].begin+2)
    }
  }
})

test('scope snapshots keep each lookup step and preserve the earlier table across shadowing',()=>{
  const source='  let x; { use x; let x; use x; let x; } use x; use y; '
  const states=run('2.7',{source}).map(({s})=>s)
  for (const s of states.slice(1)) assert.equal(source.slice(s.place,s.place+s.command.length),s.command)
  const misses=states.filter(s=>s.action==='miss')
  const hits=states.filter(s=>s.action==='hit')
  assert.equal(misses[0].place,hits[0].place)
  assert.deepEqual(hits.map(s=>s.focus),[0,1,0])
  assert.deepEqual(hits[0].levels[0].entries,[])
  assert.deepEqual(hits[1].levels[0].entries,[['x','D2']])
  assert.deepEqual(states.find(s=>s.action==='duplicate')?.levels,hits[1].levels)
  assert.deepEqual(hits[2].levels,[{id:0,entries:[['x','D1']]}])
  assert.equal(states.at(-1)!.action,'missing')
  assert.equal(states.at(-1)!.name,'y')
})
