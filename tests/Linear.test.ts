import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/lab/model'
import {
  det, dot, inequality, linearDemo, linearState, nearestProbe, parseLinear, passes,
  probes, solveLinear, type Pair,
} from '../src/lab/linear'

const presets = linearDemo.presets!
const dimensions: Record<string,number> = {'全平面':2,'半平面':2,'扇形':2,'直线':1,'射线':1,'仅原点':0}

test('B.1 各个预设都得到相应的解集和最大独立行数', () => {
  assert.equal(presets.length,6)
  for (const {label,params} of presets) {
    const frames = linearDemo.build(params)
    assert.deepEqual(frames,linearDemo.build(params))
    assert.doesNotMatch(JSON.stringify(frames),/NaN|undefined|Infinity/)
    const end = linearState(frames.at(-1)!.fig)!
    assert.equal(end.phase,'result')
    assert.equal(end.cone.shape,label)
    assert.equal(end.vectors.length,dimensions[label])
    assert.deepEqual(end.vectors,end.cone.basis)
    assert.ok(end.vectors.every(v => passes(end.rows,v) && dot(v,v)>0))
    if (end.vectors.length === 2) assert.notEqual(det(end.vectors[0],end.vectors[1]),0)
    for (const {fig,title,text} of frames) {
      assert.ok(title && text)
      assert.equal(fig.kind,'table')
      const s = linearState(fig)!
      assert.deepEqual(s.cone,solveLinear(s.rows.slice(0,s.count)))
      assert.equal(fig.head.length,1+s.vectors.length)
      assert.deepEqual(fig.data,s.rows.map(r => [inequality(r),...s.vectors.map(v => String(dot(r,v)))]))
      if (s.phase === 'collinear') {
        assert.ok(s.vectors.every(v => passes(s.rows,v)))
        assert.equal(det(s.vectors[0],s.vectors[1]),0)
      }
    }
  }
})

test('B.1 逐行加入约束，实际排除旧方向，最后可从 BAᵀ 复核结果', () => {
  const frames = linearDemo.build(defaults(linearDemo))
  const stages = frames.map(f => linearState(f.fig)!)
  assert.deepEqual(stages.map(s => s.phase),['initial','cut','cut','cut','first','collinear','independent','result'])
  assert.deepEqual(stages.slice(0,4).map(s => s.cone.shape),['全平面','半平面','扇形','扇形'])
  assert.deepEqual(stages.slice(1,4).map(s => s.vectors[0]),[[-1,-1],[1,-1],[-1,1]])
  const {rows,vectors} = stages.at(-1)!
  assert.deepEqual(vectors,[[3,1],[2,3]])
  assert.equal(det(vectors[0],vectors[1]),7)
  assert.deepEqual(vectors.map(v => rows.map(r => dot(v,r))),[[4,0,7],[5,7,0]])
  assert.deepEqual(solveLinear([[1,0],[0,1],[-2,1]]).basis,[[0,1],[1,2]])
})

test('B.1 重复约束、零行、相反方向和小于一度的窄扇形', () => {
  assert.deepEqual(solveLinear([[0,0],[0,0]]).basis,[[1,0],[0,1]])
  assert.deepEqual(solveLinear([[1,-2],[0,0],[3,-6]]).rays,[[-2,-1],[2,1]])
  assert.equal(solveLinear([[1,-2],[-3,6]]).shape,'直线')
  assert.deepEqual(solveLinear([[1,-2],[-3,6],[1,0]]).basis,[[2,1]])
  assert.deepEqual(solveLinear([[1,-2],[-3,6],[1,0],[-1,0]]).basis,[])
  const tiny = solveLinear([[8,-9],[-7,8]])
  assert.deepEqual(tiny.basis,[[9,8],[8,7]])
  assert.equal(det(tiny.basis[0],tiny.basis[1]),-1)
})

test('B.1 穷举 15,625 组三行小整数矩阵，使用格点直接复核最大独立解数', () => {
  const lattice: Pair[] = []
  for (let i=-2;i<=2;i++) for (let j=-2;j<=2;j++) lattice.push([i,j])
  const nonzero = lattice.filter(([x,y]) => x || y)
  for (const a of lattice) for (const b of lattice) for (const c of lattice) {
    const m = [a,b,c]
    const ok = ([x,y]:Pair) => m.every(([s,t]) => x*s + y*t >= 0)
    // Every boundary direction in this test has a representative in the grid.
    const good = nonzero.filter(ok)
    const dim = good.length === 0 ? 0 : good.some(([x,y]) => x*good[0][1] !== y*good[0][0]) ? 2 : 1
    const {basis,rays} = solveLinear(m)
    assert.equal(basis.length,dim)
    assert.ok(basis.every(v => ok(v) && (v[0] !== 0 || v[1] !== 0)))
    if (basis.length === 2) assert.notEqual(det(basis[0],basis[1]),0)
    assert.ok(rays.length <= 2 && rays.every(ok))
  }
})

test('B.1 拖动可选到每个允许的边界方向，试探与裁剪给出同一结果', () => {
  probes.forEach((v,i) => assert.equal(nearestProbe(v),i))
  for (let x=-9;x<=9;x++) for (let y=-9;y<=9;y++) {
    if (!x && !y) continue
    const v = probes[nearestProbe([x,y])]
    assert.ok(dot(v,[x,y])>0 && det(v,[x,y]) === 0)
  }
  const cases = [...presets.map(p => p.params.rows),'1 0\n0 1\n1 1\n3 0\n0 0','1 0\n0 1\n-1 -1\n-3 4\n0 0']
  for (const rows of cases) {
    const frames = linearDemo.build({rows})
    for (const [i,{fig}] of frames.entries()) {
      const s = linearState(fig)!
      if (s.phase !== 'cut') continue
      assert.equal(i,s.count)
      const previous = s.rows.slice(0,i-1)
      const z = s.vectors[0]
      assert.ok(passes(previous,z))
      const eliminated = (v:Pair) => dot(v,s.rows[i-1])<0
      assert.equal(eliminated(z),probes.some(v => passes(previous,v) && eliminated(v)))
    }
  }
})

test('B.1 解析中文标点和负号，拒绝越界、错误维数和非法系数', () => {
  assert.deepEqual(parseLinear(' −1，+2； 0 -0\r\n9,  -9 '),[[-1,2],[0,0],[9,-9]])
  assert.equal(inequality([-1,2]),'−x + 2y ≥ 0')
  assert.equal(inequality([0,-1]),'−y ≥ 0')
  assert.equal(inequality([0,0]),'0 ≥ 0')
  for (const rows of ['','  ','1','1 2 3','0.1 1','10 0','0 -11','1e0 1','1,,2','x 1','1 1\n'.repeat(6)]) {
    assert.throws(() => linearDemo.build({rows}),/行/)
  }
})
