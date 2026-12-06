const test=require('node:test'),assert=require('node:assert/strict'),C=require('./cutout_settings');
test('adding keyframes preserves point order and interpolates repeatable positions and visibility',()=>{
  const original=C.defaults('polygon'),mask=C.put(original,1,{points:original.keyframes[0].points.map(([x,y])=>[x+.1,y]),opacity:0});
  assert.equal(original.keyframes.length,1);assert.equal(mask.keyframes.length,2);
  const middle=C.at(mask,.5);assert.equal(middle.opacity,.5);assert.equal(middle.points[0][0],.45);
  C.at(mask,10);assert.deepEqual(C.at(mask,.5),middle);
  const replaced=C.put(mask,1.001,{...middle,opacity:.2});assert.equal(replaced.keyframes.length,2);assert.equal(replaced.keyframes[1].at,1);
});
test('new shapes have valid independent geometry and point clamps protect the canvas',()=>{
  for(const type of ['rectangle','ellipse','polygon']){const mask=C.defaults(type);assert.equal(mask.type,type);assert.equal(mask.keyframes[0].at,0);assert.ok(mask.keyframes[0].points.length>=2);}
  const a=C.defaults(),b=C.defaults();a.keyframes[0].points[0][0]=0;assert.notDeepEqual(a,b);
  const mask=C.put(b,1,{points:[[-1,0],[2,1]],opacity:2});assert.deepEqual(mask.keyframes[1].points,[[0,0],[1,1]]);assert.equal(mask.keyframes[1].opacity,1);
});
