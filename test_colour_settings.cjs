const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('./colour_settings.js');
const Show=require('./ui-redesign/show-models.js');

test('all named hues and arbitrary RGB colours produce valid copied ramps',()=>{
  assert.equal(C.presets.length,30);
  for(const p of C.presets){const grade=C.preset(p.id);assert.equal(C.normalise(grade).palette.name,p.name);assert.equal(C.ramp(grade).length,4096);}
  const a=C.preset('gold'),b=C.preset('gold');a.palette.stops[1].colour='#ff0000';assert.notEqual(a.palette.stops[1].colour,b.palette.stops[1].colour);
  assert.equal(C.custom('#63BF42').source.base,'#63bf42');
  assert.equal(C.active(C.normalise()),false);assert.equal(C.active({...b,strength:0}),false);
});

test('invalid versions, stops and compressed tone ranges fail instead of corrupting output',()=>{
  const grade=C.preset('gold');
  for(const edit of [g=>g.version=2,g=>g.gamma=NaN,g=>g.strength=1.1,g=>g.whitePoint=.01,g=>{g.blackPoint=.7;g.whitePoint=.71;},g=>g.palette.stops[2].at=.1,g=>g.palette.stops[0].at=.01,g=>g.palette.stops[1].colour='red',g=>g.source={kind:'video-frame',filename:'../donor.mp4',at:0}]){
    const bad=C.clone(grade);edit(bad);assert.throws(()=>C.normalise(bad));
  }
});

test('neutral ramp preserves tonal order and black protection only overrides its endpoint',()=>{
  const grade={...C.custom('#ffffff'),protectBlack:false,palette:{name:'Neutral',stops:[{at:0,colour:'#000000'},{at:1,colour:'#ffffff'}]}};
  const ramp=C.ramp(grade);let last=0;
  for(let i=0;i<1024;i++){const r=ramp[i*4];assert.equal(r,ramp[i*4+1]);assert.equal(r,ramp[i*4+2]);assert.ok(r>=last);last=r;}
  assert.equal(last,255);
  const tinted={...grade,palette:{name:'Tinted',stops:[{at:0,colour:'#300000'},{at:1,colour:'#ffdddd'}]}};
  assert.ok(C.ramp(tinted)[0]>0);assert.deepEqual([...C.ramp({...tinted,protectBlack:true}).slice(0,4)],[0,0,0,255]);
});

test('donor extraction is deterministic and distinguishes dominant colours',()=>{
  const pixels=new Uint8ClampedArray(400*4),colours=[[180,20,120],[240,80,20],[15,150,210],[30,210,130],[240,220,40]];
  for(let i=0;i<400;i++)pixels.set([...colours[i%5],255],i*4);
  const a=C.extract(pixels);assert.deepEqual(a,C.extract(pixels));assert.equal(a.stops.length,5);
  assert.equal(new Set(a.stops.map(s=>s.colour)).size,5);
  const black=new Uint8Array([0,0,0,255]);assert.throws(()=>C.extract(black),/almost black/);
  const white=C.extract(new Uint8Array([255,255,255,255]));assert.equal(white.limited,true);assert.equal(white.stops.length,5);
});

test('colour cues resolve independently of layout and reject ambiguous times',()=>{
  const entry={view:'dual',colourGrade:C.preset('gold'),colourCues:[{at:2,grade:C.preset('blue')},{at:1,grade:C.preset('red')}],layoutCues:[{at:1.5,view:'quad'}]};
  assert.equal(C.at(entry,.9).palette.name,'Gold');assert.equal(C.at(entry,1).palette.name,'Red');assert.equal(C.at(entry,2).palette.name,'Blue');
  C.at(entry,2).palette.stops[1].colour='#ffffff';assert.notEqual(entry.colourCues[0].grade.palette.stops[1].colour,'#ffffff');assert.equal(entry.view,'dual');
  C.validateEntry(entry,4);
  assert.throws(()=>C.validateEntry({...entry,colourCues:[...entry.colourCues,{at:2,grade:C.preset('green')}]},4),/share a time/);
  assert.throws(()=>C.validateEntry(entry,2),/Colour change time/);
  assert.equal(C.at({},3).enabled,false);
});

test('generated editions carry palettes and paced cues without changing reusable recipes',()=>{
  const library=Show.defaults();library.models[0].minutes=1;library.profiles[0].avoidRepeat=0;library.profiles[0].branding.every=0;
  library.profiles[0].pace=.5;
  for(const brick of library.bricks)for(const step of brick.steps){step.colourGrade=C.custom('#a844d0');step.colourCues=[{at:4,grade:C.preset('gold')}];}
  const before=JSON.stringify(library);
  const videos=Array.from({length:6},(_,i)=>({filename:`video${i}.mp4`,catalog:{}}));
  const result=Show.generate(library,library.models[0].id,library.profiles[0].id,videos,{minutes:1,seed:'palette'});
  assert.equal(JSON.stringify(library),before);
  for(const entry of result.entries){assert.equal(entry.colourGrade.source.base,'#a844d0');for(const cue of entry.colourCues){assert.equal(cue.at,2);assert.equal(cue.grade.palette.name,'Gold');}}
});

function animatedGrade(){
  const frames=[{at:0,colours:C.preset('red').palette.stops.map(s=>s.colour)},{at:1,colours:C.preset('blue').palette.stops.map(s=>s.colour)},{at:2,colours:C.preset('green').palette.stops.map(s=>s.colour)}];
  return C.normalise({...C.preset('gold'),source:{kind:'video-palette',filename:'donor.mp4',range:{start:3,end:5},track:{version:1,duration:2,frames},rate:1,offset:0,smoothing:0,loop:true}});
}

test('saved palette tracks resolve arbitrary seeks, offsets, rates and held ends deterministically',()=>{
  const grade=animatedGrade(),before=JSON.stringify(grade);
  assert.deepEqual(C.paletteAt(grade,0).stops, C.preset('red').palette.stops);
  assert.deepEqual(C.paletteAt(grade,1).stops,C.preset('blue').palette.stops);
  const sample=C.paletteAt(grade,.6);C.paletteAt(grade,1.8);assert.deepEqual(C.paletteAt(grade,.6),sample);
  assert.deepEqual(C.paletteAt(grade,2.6),sample);
  grade.source.rate=2;grade.source.offset=.5;assert.equal(C.sample(grade,1).time,.5);
  grade.source.loop=false;assert.equal(C.sample(grade,100).time,2);
  assert.deepEqual(C.paletteAt(grade,100).stops,C.preset('green').palette.stops);
  const copy=C.normalise(JSON.parse(before));copy.source.track.frames[0].colours[0]='#ffffff';assert.notEqual(copy.source.track.frames[0].colours[0],animatedGrade().source.track.frames[0].colours[0]);
});

test('tracks reject missing endpoints, unsupported versions and oversized or nonfinite data',()=>{
  for(const edit of [g=>g.source.track.version=2,g=>g.source.track.frames[0].at=.01,g=>g.source.track.frames[1].at=0,g=>g.source.track.frames[1].colours.pop(),g=>g.source.track.frames[1].colours[0]='blue',g=>g.source.track.duration=121,g=>g.source.offset=3,g=>g.source.rate=0,g=>g.source.smoothing=NaN,g=>g.source.loop=1,g=>g.source.range.end=6]){
    const grade=animatedGrade();edit(grade);assert.throws(()=>C.normalise(grade));
  }
  const grade=animatedGrade();grade.source.track.frames=Array.from({length:122},(_,i)=>({at:i/121*2,colours:['#000000','#111111','#555555','#aaaaaa','#ffffff']}));assert.throws(()=>C.normalise(grade));
});

test('colour identity matching prevents arbitrary cluster permutations and smoothing is baked into samples',()=>{
  const colours=['#b61632','#155bd5','#079f65','#e8b83f','#d91ea4'];
  assert.deepEqual(C.matchColours(colours,[colours[3],colours[0],colours[4],colours[2],colours[1]]),colours);
  const frames=[{at:0,colours},{at:1,colours:['#ffffff','#ffffff','#ffffff','#ffffff','#ffffff']}];
  const sharp=C.buildTrack(frames,1,0),smooth=C.buildTrack(frames,1,2);
  assert.deepEqual(sharp.frames[1].colours,['#ffffff','#ffffff','#ffffff','#ffffff','#ffffff']);
  assert.notDeepEqual(smooth.frames[1].colours,sharp.frames[1].colours);
  assert.deepEqual(C.buildTrack(frames,1,2),smooth);
});

test('colour clocks pause, resume and clamp future timestamps without changing source video speed',()=>{
  assert.equal(C.clockTime({time:3,startedAt:1000,playing:true},2500),4.5);
  assert.equal(C.clockTime({time:4.5,startedAt:2500,playing:false},9000),4.5);
  assert.equal(C.clockTime({time:4.5,startedAt:9000,playing:true},10000),5.5);
  assert.equal(C.clockTime({time:2,startedAt:2000,playing:true},1000),2);
});

test('an optional loop join blends back to the first colours while held endings keep the actual last sample',()=>{
  const grade=animatedGrade();grade.source.seam=true;
  assert.deepEqual(C.sample(grade,1.9).b.colours,C.sample(grade,0).a.colours);
  assert.deepEqual(C.paletteAt(grade,2).stops,C.preset('red').palette.stops);
  grade.source.loop=false;assert.deepEqual(C.paletteAt(grade,2).stops,C.preset('green').palette.stops);
});

test('show generation and media replacement retain self-contained donor tracks',()=>{
  const library=Show.defaults(),grade=animatedGrade();library.models[0].minutes=1;library.profiles[0].avoidRepeat=0;
  for(const b of library.bricks)for(const s of b.steps)s.colourGrade=C.clone(grade);
  const videos=Array.from({length:6},(_,i)=>({filename:`subject${i}.mp4`,catalog:{}}));
  const first=Show.generate(library,library.models[0].id,library.profiles[0].id,videos,{minutes:1,seed:'tracks'});
  for(const entry of first.entries)assert.deepEqual(entry.colourGrade,grade);
  const second=Show.generate(library,library.models[0].id,library.profiles[0].id,videos,{minutes:1,seed:'replacement',mode:'media',previous:first});
  for(const entry of second.entries)assert.deepEqual(entry.colourGrade,grade);
});

test('live colour glass retains spatial settings and has independent loop/hold timing',()=>{
  const grade=C.colourField('donor.mp4',3,8),source=grade.source;
  assert.equal(C.fieldMode(grade),true);assert.equal(C.moving(grade),true);
  assert.equal(C.animated(grade),false);assert.equal(C.active(grade),true);
  assert.equal(C.fieldTime(source,0),3);assert.equal(C.fieldTime(source,6.2),4.2);
  source.rate=2;source.offset=.5;assert.equal(C.fieldTime(source,1),5.5);
  source.loop=false;assert.equal(C.fieldTime(source,100),7.999);
  const positioned=C.normalise({...grade,field:{zoom:.5,panX:-.6,panY:.4,rotation:45,softness:.5,chroma:1.5}});
  assert.deepEqual(C.normalise(JSON.parse(JSON.stringify(positioned))),positioned);
  const copy=C.clone(positioned);copy.field.zoom=2;assert.equal(positioned.field.zoom,.5);
  assert.equal(C.colourField('long.mp4',0,600).source.range.end,600);
  C.validateEntry({colourGrade:positioned,colourCues:[{at:1,grade:C.preset('gold')}]},4);
});

test('live fields reject inconsistent modes, invalid positioning and malformed references',()=>{
  for(const edit of [g=>g.mode='palette',g=>g.source.kind='video-summary',g=>g.source.filename='../bad.mp4',g=>g.source.range.end=0,g=>g.source.offset=6,g=>g.source.rate=0,g=>g.source.loop=1,g=>g.field=null,g=>g.field=[],g=>g.field.zoom=.1,g=>g.field.panX=2,g=>g.field.rotation=181,g=>g.field.softness=NaN,g=>g.field.chroma=3]){
    const grade=C.colourField('donor.mp4',0,5);edit(grade);assert.throws(()=>C.normalise(grade));
  }
});

test('Show Builder and replacement editions preserve live donor identity, timing and positioning',()=>{
  const library=Show.defaults(),grade=C.colourField('colours.mp4',2,12);
  grade.field.rotation=45;grade.source.offset=3;grade.source.rate=.5;
  library.models[0].minutes=1;library.profiles[0].avoidRepeat=0;
  for(const b of library.bricks)for(const s of b.steps)s.colourGrade=C.clone(grade);
  const videos=Array.from({length:6},(_,i)=>({filename:`subject${i}.mp4`,catalog:{}}));
  const first=Show.generate(library,library.models[0].id,library.profiles[0].id,videos,{minutes:1,seed:'glass'});
  const second=Show.generate(library,library.models[0].id,library.profiles[0].id,videos,{minutes:1,seed:'new-glass',mode:'media',previous:first});
  for(const entry of [...first.entries,...second.entries])assert.deepEqual(entry.colourGrade,grade);
});
