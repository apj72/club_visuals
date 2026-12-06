/* Source colour palettes. Shared by the editor, output and show compiler. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ColourSettings = api;
})(globalThis, () => {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const clamp = value => Math.max(0, Math.min(1, value));
  const linear = x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  const display = x => x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055;
  const fromHex = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255);
  const toHex = rgb => '#'+rgb.map(x => Math.round(clamp(x)*255).toString(16).padStart(2,'0')).join('');
  // OKLab matrices: https://www.w3.org/TR/css-color-4/#color-conversion-code
  function lab(rgb) {
    const [r,g,b]=rgb.map(linear);
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
    const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
    const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
  }
  function rgbLinear([L,a,b]) {
    const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
    return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s];
  }
  function gamut(value) {
    let result=rgbLinear(value);
    if (!result.every(x=>x>=-1e-6&&x<=1+1e-6)) {
      let lo=0,hi=1;
      for(let i=0;i<12;i++) {
        const c=(lo+hi)/2,test=rgbLinear([value[0],value[1]*c,value[2]*c]);
        if(test.every(x=>x>=0&&x<=1))lo=c;else hi=c;
      }
      result=rgbLinear([value[0],value[1]*lo,value[2]*lo]);
    }
    return result.map(x=>clamp(display(clamp(x))));
  }
  function shades(hex) {
    const base=fromHex(hex).map(linear);
    return [.004,.06,.30,.75].map(amount=>toHex(base.map(v=>display(v*amount))))
      .concat(toHex(base.map(v=>display(v*.3+.7))));
  }
  const definitions = [
    ['red','Red','Colours','#ef453c'],['orange','Orange','Colours','#f47816'],['amber','Amber','Colours','#efa512'],
    ['yellow','Yellow','Colours','#edcf16'],['lime','Lime','Colours','#98d51b'],['green','Green','Colours','#28ae40'],
    ['emerald','Emerald','Colours','#079f65'],['mint','Mint','Colours','#55dcb0'],['teal','Teal','Colours','#12958e'],
    ['turquoise','Turquoise','Colours','#23bdba'],['cyan','Cyan','Colours','#12b9df'],['sky','Sky blue','Colours','#49a6ef'],
    ['blue','Blue','Colours','#155bd5'],['navy','Navy','Colours','#14275d'],['indigo','Indigo','Colours','#4c35bb'],
    ['violet','Violet','Colours','#853ce0'],['purple','Purple','Colours','#a030bd'],['magenta','Magenta','Colours','#d91ea4'],
    ['pink','Pink','Colours','#f06ba9'],['rose','Rose','Colours','#d85471'],['brown','Brown','Colours','#986034'],
    ['gold','Gold','Metal tones','#e8b83f'],['silver','Silver','Metal tones','#aeb8c5'],['copper','Copper','Metal tones','#c77843'],
    ['bronze','Bronze','Metal tones','#a68135'],['rose-gold','Rose gold','Metal tones','#d89c8e'],
    ['white','White','Neutrals','#ffffff'],['ivory','Ivory','Neutrals','#e6d4ac'],['grey','Grey','Neutrals','#888888'],['black','Black','Neutrals','#000000']
  ];
  const special = {
    gold:['#080503','#492308','#aa650b','#e8b83f','#fff0b0'],
    blue:['#020711','#092c61','#155bd5','#40a9ee','#c8f0ff'],
    red:['#100204','#4a0718','#b61632','#ef453c','#ffd6be'],
    white:['#080808','#626262','#ababab','#dedede','#ffffff'],
    grey:['#030303','#272727','#595959','#999999','#d1d1d1'],
    black:['#000000','#090909','#121212','#242424','#4d4d4d']
  };
  const stops = colours => colours.map((colour,i)=>({at:i/(colours.length-1),colour}));
  const presets=definitions.map(([id,name,group,base])=>({id,name,group,stops:stops(special[id]||shades(base))}));
  function base() {return {version:1,enabled:false,mode:'palette',strength:1,blackPoint:0,whitePoint:1,gamma:1,protectBlack:true,palette:{name:'Gold',stops:clone(presets.find(p=>p.id==='gold').stops)},source:{kind:'preset',id:'gold'}};}
  const check = (condition,message) => {if(!condition)throw new Error(message);};
  function number(value,min,max,name) {check(typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max,`${name} must be between ${min} and ${max}.`);return value;}
  function palette(value) {
    check(value&&typeof value==='object'&&!Array.isArray(value),'Invalid colour palette.');
    check(typeof value.name==='string'&&value.name.trim().length>0&&value.name.trim().length<=80,'Palette needs a name up to 80 characters.');
    check(Array.isArray(value.stops)&&value.stops.length>=2&&value.stops.length<=8,'Use 2–8 colour stops.');
    let previous=-1;
    const result=value.stops.map(s=>{
      check(s&&typeof s==='object','Invalid colour stop.');number(s.at,0,1,'Stop position');
      check(s.at>previous,'Colour stops need unique, increasing positions.');previous=s.at;
      check(typeof s.colour==='string'&&/^#[0-9a-f]{6}$/i.test(s.colour),'Choose a six-digit RGB colour.');
      return {at:s.at,colour:s.colour.toLowerCase()};
    });
    check(result[0].at===0&&result.at(-1).at===1,'The first and last stops must be at 0% and 100%.');
    return {name:value.name.trim(),stops:result};
  }
  function normalise(value) {
    if(value===undefined||value===null)return base();
    check(value&&typeof value==='object'&&!Array.isArray(value),'Invalid colour settings.');
    check(value.version===1,'Unsupported colour settings version.');
    check(['palette','colour-field'].includes(value.mode),'Unsupported colour mapping mode.');
    check(typeof value.enabled==='boolean'&&typeof value.protectBlack==='boolean','Invalid colour switch.');
    const result={version:1,mode:value.mode,enabled:value.enabled,protectBlack:value.protectBlack,palette:palette(value.palette)};
    for(const [key,min,max]of[['strength',0,1],['blackPoint',0,.98],['whitePoint',.02,1],['gamma',.25,4]])result[key]=number(value[key],min,max,key);
    check(result.whitePoint-result.blackPoint>=.02-1e-9,'White point must be at least 2% above black point.');
    const source=value.source===undefined?{kind:'custom'}:value.source;
    check(source&&typeof source==='object'&&!Array.isArray(source),'Invalid palette source.');
    check(['preset','custom','video-frame','video-summary','video-palette','video-field'].includes(source.kind),'Unsupported palette source.');
    check((value.mode==='colour-field')===(source.kind==='video-field'),'Moving colour glass needs a donor video.');
    if(value.mode==='colour-field'){
      const f=value.field===undefined?{}:value.field;
      check(f&&typeof f==='object'&&!Array.isArray(f),'Invalid donor positioning.');result.field={};
      for(const [key,min,max,fallback]of[['zoom',.25,4,1],['panX',-1,1,0],['panY',-1,1,0],['rotation',-180,180,0],['softness',0,1,0],['chroma',0,2,1]])result.field[key]=number(f[key]??fallback,min,max,'Donor '+key);
    }
    result.source={kind:source.kind};
    if(source.kind==='preset') {
      check(presets.some(p=>p.id===source.id),'Unknown colour preset.');result.source.id=source.id;
    }
    if(source.kind==='custom'&&source.base!==undefined){check(/^#[0-9a-f]{6}$/i.test(source.base),'Invalid base colour.');result.source.base=source.base.toLowerCase();}
    if(['video-frame','video-summary','video-palette','video-field'].includes(source.kind)) {
      check(typeof source.filename==='string'&&source.filename.length>0&&source.filename.length<=255&&!/[\\/\x00]/.test(source.filename)&&/\.mp4$/i.test(source.filename),'Invalid donor video.');
      result.source.filename=source.filename;
      if(source.kind==='video-frame')result.source.at=number(source.at,0,86400,'Donor frame time');
      else {
        check(source.range&&typeof source.range==='object','Choose a donor range.');
        const start=number(source.range.start,0,86400,'Donor In'),end=number(source.range.end,0,86400,'Donor Out');
        check(end-start>=.05-1e-9&&end-start<=(source.kind==='video-field'?86400:120)+1e-9,'Choose a valid donor range (analysis supports up to 120 seconds).');
        result.source.range={start,end};
      }
      if(source.kind==='video-palette'){
        result.source.track=track(source.track);
        check(Math.abs(result.source.track.duration-(source.range.end-source.range.start))<.001,'Palette track must match its donor range.');
        result.source.offset=number(source.offset,0,result.source.track.duration,'Palette offset');
        result.source.rate=number(source.rate,.25,4,'Palette speed');
        result.source.smoothing=number(source.smoothing,0,2,'Palette smoothing');
        check(typeof source.loop==='boolean','Invalid palette loop switch.');result.source.loop=source.loop;
        check(source.seam===undefined||typeof source.seam==='boolean','Invalid palette loop blend.');result.source.seam=source.seam===true;
      }
      if(source.kind==='video-field'){
        result.source.offset=number(source.offset,0,source.range.end-source.range.start,'Donor offset');
        result.source.rate=number(source.rate,.25,4,'Donor speed');
        check(typeof source.loop==='boolean','Invalid donor loop switch.');result.source.loop=source.loop;
      }
    }
    return result;
  }
  function preset(id) {
    const p=presets.find(p=>p.id===id);check(!!p,'Unknown colour preset.');
    return {...base(),enabled:true,palette:{name:p.name,stops:clone(p.stops)},source:{kind:'preset',id}};
  }
  function custom(hex) {check(/^#[0-9a-f]{6}$/i.test(hex),'Invalid base colour.');return {...base(),enabled:true,palette:{name:'Custom '+hex.toUpperCase(),stops:stops(shades(hex))},source:{kind:'custom',base:hex.toLowerCase()}};}
  const active = value => !!value?.enabled&&value.strength>0;
  const animated = value => value?.source?.kind==='video-palette';
  const fieldMode = value => value?.mode==='colour-field';
  const moving = value => animated(value)||fieldMode(value);
  const motionKey = value => animated(value)?'palette:'+JSON.stringify(value.source.track):fieldMode(value)?'field:'+value.source.filename+':'+JSON.stringify(value.source.range):'';
  function fieldTime(source,seconds=0){
    const duration=source.range.end-source.range.start,elapsed=Math.min(86400,Math.max(0,Number.isFinite(seconds)?seconds:0))*source.rate+source.offset;
    return source.range.start+(source.loop?elapsed%duration:Math.min(Math.max(0,duration-.001),elapsed));
  }
  function colourField(filename,start,end){return normalise({...base(),enabled:true,mode:'colour-field',palette:{...base().palette,name:'Moving colour glass'},field:{zoom:1,panX:0,panY:0,rotation:0,softness:0,chroma:1},source:{kind:'video-field',filename,range:{start,end},offset:0,rate:1,loop:true}});}
  function track(value) {
    check(value&&value.version===1,'Unsupported palette track version.');
    const duration=number(value.duration,.05,120,'Palette track length');
    check(Array.isArray(value.frames)&&value.frames.length>=2&&value.frames.length<=121,'Use 2–121 palette samples.');
    let previous=-1;
    const frames=value.frames.map(frame=>{
      check(frame&&typeof frame==='object','Invalid palette sample.');
      number(frame.at,0,duration,'Palette sample time');check(frame.at>previous,'Palette samples need unique, increasing times.');previous=frame.at;
      check(Array.isArray(frame.colours)&&frame.colours.length===5&&frame.colours.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)),'Each palette sample needs five RGB colours.');
      return {at:frame.at,colours:frame.colours.map(c=>c.toLowerCase())};
    });
    check(frames[0].at===0&&Math.abs(frames.at(-1).at-duration)<1e-6,'Palette samples must cover the complete range.');
    return {version:1,duration,frames};
  }
  function sample(value,seconds=0) {
    if(!animated(value))return null;
    const source=value.source,{duration,frames}=source.track;
    const elapsed=Math.min(86400,Math.max(0,Number.isFinite(seconds)?seconds:0))*source.rate+source.offset;
    const time=source.loop?elapsed%duration:Math.min(duration,elapsed);
    let lo=0,hi=frames.length-1;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(frames[mid].at<=time)lo=mid;else hi=mid;}
    const a=frames[lo],b=source.loop&&source.seam&&hi===frames.length-1?{at:duration,colours:frames[0].colours}:frames[hi],mix=clamp((time-a.at)/(b.at-a.at));
    return {time,a,b,mix,index:lo};
  }
  function paletteAt(value,seconds=0) {
    const sampled=sample(value,seconds);if(!sampled)return clone(value.palette);
    const colours=sampled.a.colours.map((c,i)=>toHex(fromHex(c).map((v,k)=>display(linear(v)*(1-sampled.mix)+linear(fromHex(sampled.b.colours[i])[k])*sampled.mix))));
    return {name:value.palette.name,stops:stops(colours)};
  }
  // Keep colour identities in consistent slots before temporal smoothing. Five
  // colours have only 120 assignments, small enough for an exact match.
  function matchColours(previous,colours) {
    const a=previous.map(c=>lab(fromHex(c))),b=colours.map(c=>lab(fromHex(c)));
    let best=null,cost=Infinity;
    function visit(order,used,total){
      if(total>=cost)return;
      if(order.length===5){best=[...order];cost=total;return;}
      const p=a[order.length];
      for(let i=0;i<5;i++)if(!(used&(1<<i))){const q=b[i],distance=.3*(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2;order.push(i);visit(order,used|(1<<i),total+distance);order.pop();}
    }
    visit([],0,0);return best.map(i=>colours[i]);
  }
  function buildTrack(samples,duration,smoothing=.5) {
    number(smoothing,0,2,'Palette smoothing');let previous=null;
    const frames=samples.map((frame,i)=>{
      let colours=frame.colours;
      check(Array.isArray(colours)&&colours.length===5,'Analyse five colours per sample.');
      if(previous){
        colours=matchColours(previous.colours,colours);
        const amount=smoothing===0?1:1-Math.exp(-(frame.at-previous.at)/smoothing);
        colours=colours.map((c,j)=>{
          const p=lab(fromHex(previous.colours[j])),q=lab(fromHex(c));return toHex(gamut(p.map((v,k)=>v+(q[k]-v)*amount)));
        });
      }
      previous={at:frame.at,colours:[...colours]};return previous;
    });
    return track({version:1,duration,frames});
  }
  function clockTime(clock,now=Date.now()) {
    if(!clock||!Number.isFinite(clock.time))return 0;
    return Math.max(0,clock.time)+(clock.playing&&Number.isFinite(clock.startedAt)?Math.max(0,now-clock.startedAt)/1000:0);
  }
  function at(entry,seconds) {
    let grade=entry?.colourGrade;
    for(const cue of [...entry?.colourCues||[]].sort((a,b)=>a.at-b.at)) {if(cue.at>seconds)break;grade=cue.grade;}
    return normalise(grade);
  }
  function validateEntry(entry,duration=Infinity) {
    if(entry.colourGrade!==undefined)normalise(entry.colourGrade);
    check(Array.isArray(entry.colourCues||[])&&(entry.colourCues||[]).length<=100,'Use up to 100 colour changes per clip.');
    const times=new Set();
    for(const cue of entry.colourCues||[]) {
      check(cue&&typeof cue==='object','Invalid colour change.');number(cue.at,.001,Math.min(86400,duration-.001),'Colour change time');
      check(!times.has(cue.at),'Colour changes cannot share a time.');times.add(cue.at);normalise(cue.grade);
    }
  }
  function ramp(value,size=1024) {
    const grade=normalise(value),s=grade.palette.stops.map((p,i)=>({...p,lab:lab(fromHex(i===0&&grade.protectBlack?'#000000':p.colour))}));
    const pixels=new Uint8Array(size*4);let j=0;
    for(let i=0;i<size;i++){
      const t=i/(size-1);while(j<s.length-2&&t>s[j+1].at)j++;
      const f=clamp((t-s[j].at)/(s[j+1].at-s[j].at));
      const rgb=gamut(s[j].lab.map((v,k)=>v*(1-f)+s[j+1].lab[k]*f));
      pixels.set([...rgb.map(v=>Math.round(v*255)),255],i*4);
    }
    return pixels;
  }
  function extract(data) {
    const histogram=new Map();
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<128||Math.max(data[i],data[i+1],data[i+2])<18)continue;
      const key=[data[i],data[i+1],data[i+2]].map(v=>Math.min(255,Math.floor(v/16)*16+8)).join(',');
      histogram.set(key,(histogram.get(key)||0)+1);
    }
    check(histogram.size>0,'This frame is almost black. Choose a brighter donor frame.');
    const points=[...histogram].map(([key,n])=>({lab:lab(key.split(',').map(v=>Number(v)/255)),n})).sort((a,b)=>b.n-a.n);
    const distance=(a,b)=>a.reduce((s,v,i)=>s+(v-b[i])**2,0),centres=[[...points[0].lab]];
    while(centres.length<Math.min(5,points.length)){
      let best=points[0],score=-1;
      for(const p of points){const d=Math.min(...centres.map(c=>distance(c,p.lab)))*Math.sqrt(p.n);if(d>score){score=d;best=p;}}
      centres.push([...best.lab]);
    }
    for(let round=0;round<12;round++){
      const sums=centres.map(()=>[0,0,0,0]);
      for(const p of points){let k=0;for(let j=1;j<centres.length;j++)if(distance(p.lab,centres[j])<distance(p.lab,centres[k]))k=j;
        for(let j=0;j<3;j++)sums[k][j]+=p.lab[j]*p.n;sums[k][3]+=p.n;}
      sums.forEach((s,i)=>{if(s[3])centres[i]=s.slice(0,3).map(v=>v/s[3]);});
    }
    centres.sort((a,b)=>a[0]-b[0]);
    if(centres.length===1)return {stops:stops(shades(toHex(gamut(centres[0])))),limited:true};
    return {stops:stops(centres.map(c=>toHex(gamut(c)))),limited:centres.length<3};
  }
  return {normalise,palette,preset,custom,active,animated,fieldMode,moving,motionKey,fieldTime,colourField,at,validateEntry,ramp,extract,lab,linear,display,gamut,clone,track,sample,paletteAt,buildTrack,matchColours,clockTime,stops,presets:clone(presets)};
});
