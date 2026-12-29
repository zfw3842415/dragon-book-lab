import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { middleDemos } from '../src/lab/middle'
import { frontDemos } from '../src/lab/front'
import { defaults } from '../src/lab/model'
import {
  curvePoint, graphLayouts, layoutGraph, nodeBoundary, route, traversal,
  type Box, type Drawing, type GraphFigure
} from '../src/visuals/graph-layout'

const demos={...frontDemos,...middleDemos}

function check(drawing: Drawing) {
  const {nodes,edges,width,height}=drawing
  const boxes:Box[]=[...nodes]
  for(const n of nodes) if(n.noteBox) boxes.push(n.noteBox)
  for(const e of edges) {
    if(e.label) {
      assert.ok(e.labelBox, 'Missing edge label '+e.label)
      boxes.push(e.labelBox)
    }
    for(let i=0;i<=48;i++) {
      const {x,y}=curvePoint(e.curve,i/48)
      assert.ok(x>0 && x<width && y>0 && y<height)
      for(const n of nodes) if(n.id!==e.from && n.id!==e.to)
        assert.ok(Math.abs(x-n.x)>=n.w/2 || Math.abs(y-n.y)>=n.h/2, 'Edge passes through '+n.id)
    }
  }
  for(const a of boxes) {
    assert.ok(a.x>a.w/2 && a.x+a.w/2<width && a.y>a.h/2 && a.y+a.h/2<height)
    for(const b of boxes) if(a!==b)
      assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2 || Math.abs(a.y-b.y)>=(a.h+b.h)/2)
  }
}

test('Graphs fit narrow and wide viewports without overlapping labels or nodes',()=>{
  for(const id of ['3.4','3.6','7.3','8.4','8.5','8.10']) {
    const demo=demos[id]
    const inputs=[defaults(demo),...(demo.presets??[]).map(p=>({...defaults(demo),...p.params}))]
    for(const values of inputs) {
      const frames=demo.build(values)
      const snapshot=JSON.stringify(frames)
      for(const width of [270,520,880]) {
        const layouts=graphLayouts(frames,width,id)
        for(const [fig,drawing] of layouts) {
          assert.equal(drawing.nodes.length,fig.nodes.length)
          assert.equal(drawing.edges.length,fig.edges.length)
          check(drawing)
        }
      }
      assert.equal(JSON.stringify(frames),snapshot)
    }
  }
})

test('Self, return, and parallel edges take distinct paths, including at a diamond',()=>{
  const fig:GraphFigure={kind:'graph',nodes:[
    {id:'a',label:'a',x:13,y:45,shape:'circle'},
    {id:'b',label:'条件',x:82,y:45,shape:'diamond'}
  ],edges:[
    {from:'a',to:'a',label:'x'}, {from:'a',to:'a',label:'y'},
    {from:'a',to:'b',label:'0'}, {from:'a',to:'b',label:'1'},
    {from:'b',to:'a',label:'ε',dashed:true}
  ]}
  const d=layoutGraph(fig,320)
  check(d)
  assert.equal(new Set(d.edges.map(e=>e.key)).size,5)
  const centers=d.edges.map(e=>curvePoint(e.curve,.5))
  assert.equal(new Set(centers.map(p=>[Math.round(p.x),Math.round(p.y)].join(','))).size,5)
  const diamond=d.nodes[1], p=nodeBoundary(diamond,{x:1,y:1})
  assert.ok(Math.abs(2*(p.x-diamond.x)/diamond.w+2*(p.y-diamond.y)/diamond.h-1)<1e-6)
  for(const e of d.edges) for(const t of [.15,.4,.85,1]) {
    const tip=curvePoint(e.curve,t)
    const [x,y]=route(e.curve,t).split(' ').slice(-2).map(Number)
    assert.ok(Math.hypot(x-tip.x,y-tip.y)<1e-6)
  }
})

test('A growing control-flow graph preserves block positions and all branch labels',()=>{
  const id='8.4', demo=demos[id]
  const source=[8,7,6,5,4,3,2,1].map(n=>'if a goto '+n).join('\n')
  const frames=demo.build({...defaults(demo),source})
  const layouts=graphLayouts(frames,270,id)
  const snapshots=Array.from(layouts.values())
  assert.ok(snapshots.length>1)
  const centers=(d:Drawing)=>d.nodes.map(n=>[n.id,n.x,n.y])
  for(const d of snapshots) {
    assert.deepEqual(centers(d),centers(snapshots[0]))
    check(d)
  }
})

test('Static link initialization follows S to Q to P before wiring R to P',()=>{
  const id='7.3', demo=demos[id]
  const frames=demo.build({...defaults(demo),mode:'访问链'})
  const layouts=graphLayouts(frames,430,id)
  const d=layouts.get(frames[2].fig as GraphFigure)!
  const timing=traversal(d,layouts.get(frames[1].fig as GraphFigure),id,2,'访问链')
  const order=d.edges.slice().sort((a,b)=>timing.get(a.key)!.delay-timing.get(b.key)!.delay)
  assert.deepEqual(order.map(e=>e.from+e.to),['SQ','QP','RP'])
})

// The overlay animates a short stroke along a cable. The underlying arrow
// must already connect both nodes before the first animation tick.
for(const width of [327,750]) test('8.5 renders full DAG wires on entry and relayout at '+width+'px',async t=>{
  const vite=await createServer({
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'custom',
    optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null,ws:false},
    plugins:[{
      name:'graph-test-width',enforce:'pre',
      load(id){
        if(id.endsWith('/src/visuals/useBoardWidth.ts'))
          return 'export const useBoardWidth=()=>({ref:null,width:'+width+'})'
      }
    }]
  })
  t.after(()=>vite.close())
  const {default:Graph}=await vite.ssrLoadModule('/src/visuals/Graph.tsx') as typeof import('../src/visuals/Graph')
  const id='8.5', demo=demos[id], values=defaults(demo), frames=demo.build(values)
  const layouts=graphLayouts(frames,width,id), noop=()=>{}
  let inserted=false, reflowed=false
  for(const [index,{fig}] of frames.entries()){
    if(fig.kind!=='graph')continue
    const previous=Math.max(0,index-1), before=frames[previous].fig
    const old=before.kind==='graph'?layouts.get(before)?.edges:undefined
    const {edges}=layouts.get(fig)!
    const starting=edges.map(edge=>{
      const prior=old?.find(e=>e.key===edge.key)
      if(!prior)inserted=true
      else if(route(prior.curve)!==route(edge.curve))reflowed=true
      return prior??edge
    })
    for(const reduced of [false,true]){
      const html=renderToStaticMarkup(createElement(Graph,{
        id,fig,frames,index,previous,values,playing:true,speed:1,reduced,
        jump:noop,change:noop,pause:noop,fallback:null
      }))
      const paths=[...html.matchAll(/<path\b[^>]*>/g)]
        .filter(([tag])=>/\bclass="[^"]*\bdgx-wire\b/.test(tag))
        .map(([tag])=>tag.match(/\sd="([^"]+)"/)?.[1])
      // An existing edge can interpolate from its last full curve. Reduced
      // motion must use the destination geometry immediately. Keep duplicates
      // when comparing paths because p * q may share both operand nodes.
      const expected=(reduced?edges:starting).map(e=>route(e.curve))
      assert.deepEqual(paths.sort(),expected.sort(),'Frame '+index+', reduced='+reduced)
    }
  }
  assert.ok(inserted&&reflowed,'The example must exercise both edge creation and relayout')
})
