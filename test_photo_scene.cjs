const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('./photo_scene.js');
const photoSource={url:'/photo-asset/'+'a'.repeat(24)+'/'+'b'.repeat(24)+'.jpg',name:'Art',mode:'surface',repeat:1};
const scene=(count=6)=>({enabled:true,seed:7,speed:2,collisions:true,objects:Array.from({length:count},(_,i)=>({id:'o'+i,geometry:Object.keys(P.GEOMETRIES)[i%5],size:.1+i%3*.03,speed:1,spin:24,photoSource}))});
test('normalisation bounds the scene and rejects non-local photo sources',()=>{
  const value=P.normalise({...scene(40),speed:Infinity,objects:[{id:'x',photoSource:{url:'https://example.com/x.jpg'},size:999},...scene(40).objects]});
  assert.equal(value.objects.length,24);assert.equal(value.objects[0].size,.4);assert.equal(value.objects[0].photoSource.url,'');assert.equal(value.speed,1);
  assert.equal(P.normalise().enabled,false);
});
test('wall impacts reverse velocity and elastic sphere contacts respect relative mass',()=>{
  const sim=new P.Simulator(scene(2),1);
  sim.bodies.forEach(b=>{b.geometry='sphere';b.spin=0;b.size=.1;b.y=.5;b.vy=0;});
  const [a,b]=sim.bodies;a.x=.4;b.x=.495;a.vx=.2;b.vx=-.2;
  sim.step();assert.ok(a.vx<0&&b.vx>0);assert.ok(b.x-a.x>=.1-1e-7);
  a.x=.049;a.vx=-.3;b.x=.8;b.vx=0;sim.step();assert.ok(a.vx>0);assert.ok(a.x>=.05);
  a.size=.2;a.x=.4;a.vx=.2;b.size=.1;b.x=.54;b.vx=-.2;
  const energy=()=>a.size*a.size*(a.vx*a.vx+a.vy*a.vy)+b.size*b.size*(b.vx*b.vx+b.vy*b.vy);
  const momentum=a.size*a.size*a.vx+b.size*b.size*b.vx,before=energy();sim.step();
  assert.ok(Math.abs(momentum-a.size*a.size*a.vx-b.size*b.size*b.vx)<1e-9);
  assert.ok(Math.abs(energy()-before)<1e-9);
});
test('rotating projected cube hulls collide with spheres and other cubes',()=>{
  const box={geometry:'box',size:.2,spin:0,phase:30,x:.5,y:.5},sphere={geometry:'sphere',size:.2,spin:0,phase:0,x:.63,y:.5};
  const a=P.shape(box,0),b=P.shape(sphere,0);
  assert.ok(a.polygon.length>=4);assert.ok(P.contact(box,sphere,a,b)?.depth>0);
  assert.ok(P.contact(box,{...box,x:.62},a,a)?.depth>0);
  assert.equal(P.contact(box,{...sphere,x:.9},a,b),null);
});
test('all photo geometries survive normalisation and provide finite collision outlines',()=>{
  for(const geometry of Object.keys(P.GEOMETRIES)){
    assert.equal(P.normalise({objects:[{geometry}]}).objects[0].geometry,geometry);
    for(const time of [0,.5,3,8]){
      const s=P.shape({geometry,size:.2,spin:24,phase:30},time);
      assert.ok(s.bounds.every(Number.isFinite));assert.ok(s.radius>0);
      if(geometry!=='sphere')assert.ok(s.polygon.length>=4);
    }
  }
});
test('fixed-step motion reproduces the same frame after seeks and different render cadences',()=>{
  const value=scene(8),a=new P.Simulator(value,16/9),b=new P.Simulator(value,16/9);
  for(let frame=0;frame<241;frame++)a.sample(frame/24);
  assert.deepEqual(a.sample(10),b.sample(10));
  b.sample(2);assert.deepEqual(a.sample(10),b.sample(10));
  const paused=a.sample(10);assert.deepEqual(a.sample(10),paused);
});
test('mixed sizes remain inside landscape, portrait and square frame edges',()=>{
  for(const aspect of [16/9,9/16,1]){
    const sim=new P.Simulator(scene(12),aspect);
    for(let time=0;time<=20;time+=.2){
      const bodies=sim.sample(time);
      for(const b of bodies){const [l,d,r,t]=b.bounds;assert.ok(b.x*aspect+l>=-1e-8&&b.x*aspect+r<=aspect+1e-8);assert.ok(b.y+d>=-1e-8&&b.y+t<=1+1e-8);}
      for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
        const a={...bodies[i],x:bodies[i].x*aspect},b={...bodies[j],x:bodies[j].x*aspect};
        const c=P.contact(a,b,a,b);assert.ok(!c||c.depth<.0005,'Objects overlap after collision resolution');
      }
    }
    const sizes=sim.sample(0).map(b=>b.size);assert.ok(Math.abs(sizes[0]/sizes[2]-.1/.16)<1e-10);
  }
});
