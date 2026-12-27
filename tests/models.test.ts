import test from 'node:test'
import assert from 'node:assert/strict'
import { sections } from '../src/course'
import { defaults, labList, registry, type Demo, type Figure, type Frame, type Row, type Values } from '../src/lab'
import { execution } from '../src/lab/appendix'
import { parseTimeline } from '../src/lab/front/grammar'
import { scannerState } from '../src/lab/front/scanner'
import { productPlan } from '../src/lab/advanced/locality'

// Short, valid replacements for every editable source outside Appendix A.
// These exercise zero iterations, empty roots, single nodes and epsilon moves.
const minimal:Record<string,Values>={
  '1.2':{source:'x = 1'},
  '2.1':{source:'a'},'2.2':{source:'0'},'2.3':{source:'0'},'2.4':{source:'x'},
  '2.5':{source:'x'},'2.6':{source:'x'},'2.7':{source:'{}'},'2.8':{source:'x'},
  '3.1':{source:'x'},'3.2':{source:'x'},'3.3':{source:'ε'},'3.4':{source:'0'},
  '3.5':{source:'(',key:'x'},'3.6':{source:'ε',word:''},'3.7':{source:'ε'},
  '3.8':{source:'a',second:'a',word:'a'},'3.9':{source:'ε'},
  '4.1':{source:'x;'},'4.2':{source:'S -> ε',word:''},'4.3':{source:'S -> a'},
  '4.4':{source:'S -> ε',word:''},'4.5':{source:'S -> ε',word:''},
  '4.6':{source:'S -> ε',word:''},'4.7':{source:'S -> ε',word:''},
  '4.8':{source:'0'},'4.9':{source:'0;'},
  '5.1':{source:'0'},'5.3':{source:'1'},'5.4':{source:'x'},'5.5':{source:'x'},
  '6.1':{source:'x'},'6.2':{source:'x'},'6.3':{source:'int x'},
  '6.4':{dims:'1 1',source:'0 0'},'6.5':{source:'x',env:'x:int'},
  '6.6':{source:'p',values:''},'6.7':{source:'p'},'6.8':{source:'0'},'6.9':{source:'f()'},
  '7.4':{source:'+1'},'7.5':{source:'',roots:''},'7.6':{source:'',roots:''},
  '7.7':{source:'',roots:'',write:'AC'},'7.8':{source:'',roots:''},
  '8.1':{source:'a'},'8.2':{source:'LD R0,#1',memory:''},
  '8.4':{source:'return x'},'8.5':{source:'x=1',live:''},'8.6':{source:'x=1',live:''},
  '8.7':{source:'ADD R0,R0,#0',memory:''},'8.8':{source:'a'},'8.9':{source:'x'},
  '8.10':{source:'x'},'8.11':{source:'x'},
  '9.1':{source:'x=1'},'9.3':{source:'- -'},'9.4':{up:'0 0',down:'0 0'},
  '9.5':{source:'0 0 1'},'9.7':{source:'x'},'9.8':{start:'0 0',coeff:'0 0'},
  '11.1':{source:'1 1 1 1'},'11.4':{u:'0 0 0',v:'0 0 0'},'11.5':{source:'0 -6'},
  '11.6':{write:'1 0',read:'1 0'},'11.8':{source:'1 1'},'11.9':{source:'0 0'},
  '12.1':{source:'0 0',coeff:'0 0'},'12.2':{left:'0 0 1',right:'0 0 1'},
  '12.3':{source:'edge(a,a).'},'12.4':{source:'a = new A\nb = a',query:'a b'},
  '12.5':{source:'A',links:'- - -'},'12.6':{source:'A A'},
  '12.7':{source:'-',query:'aH'},'B.1':{rows:'0 0'}
}

// Keep a preset's text fields together. A grammar and a sentence, for example,
// form one input. Exhaust the independent selectors and numeric boundaries.
function inputs(id:string,demo:Demo) {
  const initial=defaults(demo), controls=demo.controls??[]
  const seeds=[initial,...(demo.presets??[]).map(p=>({...initial,...p.params}))]
  if (minimal[id]) seeds.push({...initial,...minimal[id]})
  const runs=new Map<string,Values>()
  function add(v:Values) {
    runs.set(JSON.stringify(controls.map(c=>v[c.key])),v)
  }
  for (const seed of seeds) {
    add(seed)
    let combinations=[seed]
    for (const c of controls) {
      let options=c.values
      if (options) assert.ok(options.includes(seed[c.key]),c.label)
      else if (c.kind==='number') {
        const value=+seed[c.key]
        assert.ok(Number.isInteger(value)&&value>=c.min!&&value<=c.max!,c.label)
        // Exhaust small integer grids. For wide sliders combine the extrema
        // and also probe zero, the midpoint, and the two inner neighbors.
        const min=c.min!,max=c.max!
        if(max-min<=10) options=Array.from({length:max-min+1},(_,i)=>String(min+i))
        else {
          options=[c.initial,seed[c.key],String(min),String(max)]
          for (const x of [min+1,max-1,Math.trunc((min+max)/2),0]) {
            if (min<=x&&x<=max) add({...seed,[c.key]:String(x)})
          }
        }
      } else {
        assert.equal(typeof seed[c.key],'string',c.label)
        if (c.maxLength!==undefined) assert.ok(seed[c.key].length<=c.maxLength,c.label)
      }
      if (options) combinations=combinations.flatMap(v=>[...new Set(options)].map(x=>({...v,[c.key]:x})))
    }
    combinations.forEach(add)
  }
  return {seeds,runs:[...runs.values()]}
}

// JSON.stringify converts NaN/Infinity to null and silently drops optional fields.
// Check the raw states, including metadata shared by more than one frame.
function clean(value:unknown,seen:WeakSet<object>) {
  if (typeof value==='number') assert.ok(Number.isFinite(value),String(value))
  if (typeof value==='string') assert.doesNotMatch(value,/NaN|undefined|Infinity/)
  if (typeof value!=='object'||value===null||seen.has(value)) return
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      assert.notEqual(item,undefined,'missing array element')
      clean(item,seen)
    }
  } else if (value instanceof Map) {
    for(const [key,item] of value) {clean(key,seen);clean(item,seen)}
  } else if (value instanceof Set) {
    for (const item of value) clean(item,seen)
  } else {
    for (const item of Object.values(value)) clean(item,seen)
  }
}

function index(i:number,n:number) {
  assert.ok(Number.isInteger(i)&&i>=0&&i<n,'index '+i+' outside [0, '+n+')')
}
function positions(ids:number[]|undefined,n:number) {
  for (const i of ids??[]) index(i,n)
}
function strings(items:string[]) {
  assert.ok(Array.isArray(items))
  for (const item of items) assert.equal(typeof item,'string')
}
function row(r:Row) {
  assert.equal(typeof r.label,'string')
  // An empty set, an idle core and an empty operand stack are all legitimate.
  strings(r.cells)
  positions(r.mark,r.cells.length)
}
type Matrix=Extract<Figure,{kind:'matrix'}>
function matrix(g:Matrix|NonNullable<Matrix['second']>) {
  assert.ok(Number.isInteger(g.w)&&g.w>0&&Number.isInteger(g.h)&&g.h>0)
  for(const set of [g.active,g.visited??[]]) {
    positions(set,g.w*g.h)
    assert.equal(new Set(set).size,set.length)
  }
  if(g.labels) {strings(g.labels);assert.equal(g.labels.length,g.w*g.h)}
}

function figure(g:Figure,frames:Frame[],i:number,v:Values) {
  if(g.kind==='trace'||g.kind==='graph') {
    if (g.source) strings(g.source)
    positions(g.cursor,g.source?.length??0)
  }
  switch(g.kind) {
    case 'machine':
      index(g.mode,3)
      index(g.highlight,4)
      strings(g.labels)
      assert.equal(g.labels.length,3)
      assert.equal(g.output,+v.factor * +v.n)
      for(const dest of g.links??[]) index(dest,frames.length)
      if (i===frames.length-1) assert.equal(g.highlight,3)
      break
    case 'flow':
      index(g.active,g.blocks.length)
      for (const [name,detail] of g.blocks) assert.ok(name.trim()&&detail.trim())
      if(g.jump) {
        assert.equal(g.blocks.length,frames.length)
        assert.equal(g.active,i)
        assert.equal(g.blocks[i][0],frames[i].title)
        assert.equal(g.blocks[i][1],g.value)
      }
      break
    case 'trace':
      // Closing the outermost block removes the last environment.
      if(!g.rows.length) assert.ok(g.caption&&g.footer)
      g.rows.forEach(row)
      break
    case 'graph': {
      const ids=new Set(g.nodes.map(n=>n.id))
      assert.ok(ids.size>0)
      assert.equal(ids.size,g.nodes.length)
      for(const node of g.nodes) {
        assert.ok(node.id&&node.label.trim())
        assert.ok(node.x>=0&&node.x<=100&&node.y>=0&&node.y<=100)
        if(node.jump!==undefined) {
          index(node.jump,frames.length)
          const target=frames[node.jump].fig
          // Code-selection trees may link directly to an instruction table.
          if (target.kind==='graph') assert.ok(target.nodes.some(n=>n.id===node.id&&n.active),node.id)
        }
      }
      for(const edge of g.edges) assert.ok(ids.has(edge.from)&&ids.has(edge.to),edge.from+' → '+edge.to)
      break
    }
    case 'table':
      strings(g.head)
      assert.ok(g.head.length)
      for (const r of g.data) {strings(r);assert.equal(r.length,g.head.length)}
      // Summary frames in 6.3 and 8.7 use -1 to clear the highlighted row.
      if(g.row!==undefined&&g.row!==-1) index(g.row,g.data.length)
      for (const cell of g.active??[]) {
        assert.equal(cell.length,2)
        index(cell[0],g.data.length)
        index(cell[1],g.head.length)
      }
      break
    case 'memory':
      assert.ok(g.slots.length>0&&g.title.trim())
      for(const slot of g.slots) {
        assert.equal(typeof slot.label,'string')
        assert.ok((slot.length??1)>0)
      }
      g.side?.forEach(row)
      break
    case 'matrix':
      matrix(g)
      if(g.second) matrix(g.second)
      break
    default: {
      const unknown:never=g
      assert.fail('unknown figure '+String(unknown))
    }
  }
}

function timeline(id:string,v:Values,frames:Frame[]) {
  const n=+v.n,last=frames.at(-1)!.fig
  const parse=parseTimeline(frames)
  const seen=new WeakSet<object>()
  const written:string[]=[]
  let blockDepth=0
  for(const [i,frame] of frames.entries()) {
    try {
      clean(frame,seen)
      assert.ok(frame.title.trim()&&frame.text.trim())
      const g=frame.fig
      figure(g,frames,i,v)

      const moment=parse[i]
      if(moment) {
        const {before,after,action,run,hot,removed}=moment
        assert.equal(action.pos,before.pos)
        assert.equal(run.tokens.length,run.symbols.length)
        for(const state of [before,after]) {
          index(state.pos,run.tokens.length+1)
          for(const key of state.order) assert.ok(state.nodes[key])
          for(const [key,node] of Object.entries(state.nodes)) {
            assert.equal(node.id,key)
            for(const child of node.kids) assert.ok(state.nodes[child])
          }
        }
        for(const key of hot) assert.ok(after.nodes[key])
        for(const key of removed) assert.ok(before.nodes[key])
        if(action.type==='accept'&&run.direction!=='derive') assert.equal(after.pos,run.tokens.length)
      }

      const scan=scannerState(g)
      if(scan?.view==='buffers') {
        assert.equal(g.kind,'trace')
        const size=g.rows[scan.half].cells.length-1
        assert.equal(size,n)
        assert.deepEqual(g.rows[scan.half].mark,[scan.slot])
        assert.ok(scan.begin+scan.saved<=scan.forward&&scan.forward<=v.source.length)
        assert.equal(g.rows[2].cells[0],v.source.slice(scan.begin,scan.forward)||'∅')
      }
      if(scan?.view==='number') {
        assert.equal(g.kind,'graph')
        assert.ok(g.nodes[scan.q].active)
        assert.ok(scan.accepted<=scan.probe&&scan.probe<=v.source.length)
      }
      if (id==='7.1'||id==='7.4') {
        assert.equal(g.kind,'memory')
        assert.equal(g.slots.reduce((sum,s)=>sum+s.length!,0),id==='7.1'?256:+v.capacity)
      }
      if (id==='7.2') {
        assert.equal(g.kind,'memory')
        assert.equal(g.slots.length-1,+g.side![0].cells[0])
      }
      if (id==='10.1') {
        assert.equal(g.kind,'table')
        const cycle=g.data[g.row!]
        assert.equal(+cycle[0],i+1)
        written.push(...(cycle.at(-1)!.match(/I\d+/g)??[]))
      }
      if (id==='11.3') {
        assert.equal(g.kind,'matrix')
        assert.equal(g.visited!.length,i+1)
        assert.equal(g.visited!.at(-1),g.active[0])
        assert.equal(g.labels![g.active[0]],String(i+1))
      }
      if (id==='A.3') {
        assert.equal(g.kind,'trace')
        assert.deepEqual(g.cursor,[i])
        assert.deepEqual(g.rows[2].cells,g.source!.slice(0,i+1))
      }
      if (id==='A.4') {
        assert.equal(g.kind,'trace')
        assert.ok(Math.abs(g.rows.length-blockDepth)<=1)
        blockDepth=g.rows.length
      }
      const vm=execution(g)
      if(vm) {
        assert.equal(g.kind,'trace')
        assert.equal(vm.source,v.source)
        assert.equal(vm.end,i+1)
        assert.equal(vm.run.events.length,frames.length)
        const event=vm.run.events[i]
        index(event.pc,vm.program.code.length)
        assert.equal(g.caption,vm.program.code[event.pc].text)
        assert.equal(g.footer,event.effects)
        if (event.failure) assert.equal(i,frames.length-1)
      }
    } catch (error) {
      throw new Error('frame '+(i+1)+' '+frame.title,{cause:error})
    }
  }
  if(id==='7.2') {
    assert.equal(last.kind,'memory')
    assert.equal(last.slots.length,1)
    const expected=v.mode==='阶乘'?Array.from({length:n},(_,i)=>i+1).reduce((a,b)=>a*b,1):n*(n+1)/2
    assert.equal(last.side![2].cells[0],String(expected))
  }
  if(id==='10.1') assert.deepEqual(written,Array.from({length:n},(_,i)=>'I'+(i+1)))
  if(id==='11.2') {
    const plan=productPlan(frames)
    assert.ok(plan)
    assert.equal(plan.size,n)
    assert.equal(plan.progress.length,n**3)
    assert.equal(frames.length,n**3+1)
    const result=Array<number>(n*n).fill(0)
    for(const [index,t] of plan.progress.entries()) {
      const g=frames[index].fig
      assert.equal(g.kind,'matrix')
      assert.deepEqual(g.active,[t.ai])
      assert.deepEqual(g.second!.active,[t.bi])
      assert.equal(t.old,result[t.ci])
      result[t.ci]+=plan.a[t.ai]*plan.b[t.bi]
      assert.equal(t.result,result[t.ci])
    }
    assert.equal(last.kind,'matrix')
    assert.deepEqual(last.labels,result.map(String))
  }
  if(id==='11.3') assert.equal(frames.length,v.shape==='完整方阵'?n*n:n*(n+1)/2)
  if(id==='11.9') {
    // An illegal wave is an intentional lesson. Check the violating endpoints.
    const [a,b]=v.source.trim().split(/\s+/).map(Number)
    const bad=Array.from({length:n*n},(_,i)=>i).filter(i=>(i>=n&&a<=0)||(i%n!==0&&b<=0))
    assert.equal(last.kind,'matrix')
    assert.deepEqual(new Set(last.active),new Set(bad))
  }
  if(id==='11.10') {
    assert.equal(last.kind,'table')
    const expected=Array.from({length:n-1},(_,i)=>4*i+6).join(' ')
    for(const row of last.data) assert.equal(row[2],expected)
  }
  if(id==='A.4') assert.equal(blockDepth,0)
}

function play(id:string,values:Values) {
  try {
    const frames=registry[id].build(Object.freeze({...values}))
    assert.ok(frames.length>0)
    timeline(id,values,frames)
    return frames
  } catch(error) {
    throw new Error(id+' '+JSON.stringify(values),{cause:error})
  }
}

test('registry and course contain the same 106 sections and valid editor controls',()=>{
  const ids=sections.map(s=>s.id)
  assert.equal(ids.length,106)
  assert.deepEqual(labList.map(s=>s.id),ids)
  assert.deepEqual(Object.keys(registry).sort(),[...ids].sort())
  for (const [id,d] of Object.entries(registry)) {
    const c=d.controls??[],base=defaults(d)
    for (const key of Object.keys(minimal[id]??{})) assert.ok(Object.hasOwn(base,key),id+' '+key)
    assert.ok(d.title.trim(),id)
    assert.equal(c.length,Object.keys(base).length,id)
    for(const option of c) {
      assert.ok(option.key&&option.label.trim(),id)
      if(option.values) assert.equal(new Set(option.values).size,option.values.length,id)
      if(option.kind==='number') assert.ok(Number.isInteger(option.min)&&Number.isInteger(option.max)&&option.min!<=option.max!,id)
    }
    for(const p of d.presets??[]) {
      assert.ok(p.label.trim(),id)
      for(const key of Object.keys(p.params)) assert.ok(Object.hasOwn(base,key),id+' '+key)
    }
  }
})

test('every preset, selector combination and numeric boundary plays without stale frames',t=>{
  let cases=0,steps=0,presets=0
  const kinds=new Set<Figure['kind']>()
  for(const {id} of labList) {
    const demo=registry[id],{seeds,runs}=inputs(id,demo)
    presets+=demo.presets?.length??0
    const snapshots=seeds.map(values=>{
      const frames=play(id,values)
      return {values,frames,snapshot:structuredClone(frames)}
    })
    for(const v of runs) {
      const frames=play(id,v)
      frames.forEach(f=>kinds.add(f.fig.kind))
      cases++
      steps+=frames.length
    }
    // Return through the same presets in the opposite order. Both the old
    // frame arrays and a fresh replay must retain the original timeline.
    for(const {values,frames,snapshot} of snapshots.reverse()) {
      const label=id+' '+JSON.stringify(values)
      assert.deepEqual(frames,snapshot,label+' mutated a prior run')
      assert.deepEqual(play(id,values),snapshot,label+' replay changed')
    }
  }
  assert.deepEqual([...kinds].sort(),['flow','graph','machine','matrix','memory','table','trace'])
  t.diagnostic(labList.length+' lessons, '+presets+' presets, '+cases+' distinct inputs, '+steps+' frames before replay')
})

test('empty blocks leave no nonexistent declarations or instruction rows selected',()=>{
  for(let i=1;i<=9;i++) play('A.'+i,{source:'{}'})
})

test('teaching examples can end at a conflict or a diagnostic without leaking a model exception',()=>{
  const conflict=play('4.8',{...defaults(registry['4.8']),mode:'保留冲突'})
  assert.equal(parseTimeline(conflict).at(-1)?.action.type,'decide')
  const fail=play('A.9',{source:'{ int x; x = 1 / 0; }'})
  const vm=execution(fail.at(-1)!.fig)
  assert.ok(vm?.run.events.at(-1)?.failure)
  const guarded=play('A.6',defaults(registry['A.6']))
  assert.ok(execution(guarded.at(-1)!.fig)?.run.events.every(e=>!e.failure))
})
