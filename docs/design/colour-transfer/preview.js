'use strict';
// Standalone design experiment. No controller API, storage or output commands.
(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('preview');
  const gl = canvas.getContext('webgl2', {preserveDrawingBuffer: true, alpha: false});
  if (!gl) { $('status').textContent = 'This colour preview needs WebGL2. The full design is available above.'; return; }
  const presets = {
    gold: ['#080503', '#492308', '#aa650b', '#e8b83f', '#fff0b0'],
    blue: ['#020711', '#092c61', '#155bd5', '#40a9ee', '#c8f0ff'],
    red: ['#100204', '#4a0718', '#b61632', '#ef453c', '#ffd6be']
  };
  let colours = [...presets.gold], lastPreset = 'gold', view = 'result';
  let subject, donor, subjectURL, donorURL, subjectGeneration = 0, donorGeneration = 0;
  let sourceDirty = true, drawing = false;
  const linear = x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  const display = x => x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055;
  const clamp = x => Math.max(0, Math.min(1, x));
  // OKLab conversion matrices: https://www.w3.org/TR/css-color-4/#color-conversion-code
  function lab(rgb) {
    const [r, g, b] = rgb.map(linear);
    const l = Math.cbrt(.4122214708*r + .5363325363*g + .0514459929*b);
    const m = Math.cbrt(.2119034982*r + .6806995451*g + .1073969566*b);
    const s = Math.cbrt(.0883024619*r + .2817188376*g + .6299787005*b);
    return [.2104542553*l + .793617785*m - .0040720468*s,
      1.9779984951*l - 2.428592205*m + .4505937099*s,
      .0259040371*l + .7827717662*m - .808675766*s];
  }
  function rgbLinear([L, a, b]) {
    const l = (L + .3963377774*a + .2158037573*b) ** 3;
    const m = (L - .1055613458*a - .0638541728*b) ** 3;
    const s = (L - .0894841775*a - 1.291485548*b) ** 3;
    return [4.0767416621*l - 3.3077115913*m + .2309699292*s,
      -1.2684380046*l + 2.6097574011*m - .3413193965*s,
      -.0041960863*l - .7034186147*m + 1.707614701*s];
  }
  function gamut(value) {
    let result = rgbLinear(value);
    if (result.every(x => x >= -1e-6 && x <= 1 + 1e-6)) return result.map(x => clamp(display(clamp(x))));
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) {
      const c = (lo + hi) / 2;
      const test = rgbLinear([value[0], value[1]*c, value[2]*c]);
      if (test.every(x => x >= 0 && x <= 1)) lo = c; else hi = c;
    }
    result = rgbLinear([value[0], value[1]*lo, value[2]*lo]);
    return result.map(x => clamp(display(clamp(x))));
  }
  const fromHex = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i+2), 16) / 255);
  const toHex = rgb => '#' + rgb.map(x => Math.round(clamp(x)*255).toString(16).padStart(2, '0')).join('');
  function shades(hex) {
    const base = fromHex(hex).map(linear);
    return [.004, .06, .30, .75].map(amount => toHex(base.map(v => display(v*amount))))
      .concat(toHex(base.map(v => display(v*.3 + .7))));
  }
  const baseColours = {
    orange:'#f47816', amber:'#efa512', yellow:'#edcf16', lime:'#98d51b',
    green:'#28ae40', emerald:'#079f65', mint:'#55dcb0', teal:'#12958e',
    turquoise:'#23bdba', cyan:'#12b9df', sky:'#49a6ef', navy:'#14275d',
    indigo:'#4c35bb', violet:'#853ce0', purple:'#a030bd', magenta:'#d91ea4',
    pink:'#f06ba9', rose:'#d85471', brown:'#986034', silver:'#aeb8c5',
    copper:'#c77843', bronze:'#a68135', 'rose-gold':'#d89c8e', ivory:'#e6d4ac'
  };
  for (const [name, hex] of Object.entries(baseColours)) presets[name] = shades(hex);
  presets.white = ['#080808','#626262','#ababab','#dedede','#ffffff'];
  presets.grey = ['#030303','#272727','#595959','#999999','#d1d1d1'];
  presets.black = ['#000000','#090909','#121212','#242424','#4d4d4d'];
  function shader(type, source) {
    const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    in vec2 position; out vec2 uv;
    void main(){uv=position*.5+.5; gl_Position=vec4(position,0.,1.);}`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform sampler2D source; uniform sampler2D ramp;
    uniform float strength; uniform float gamma; uniform int comparison;
    in vec2 uv; out vec4 colour;
    vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
    vec3 srgb(vec3 c){c=max(c,vec3(0.));return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));}
    void main(){
      vec3 original=texture(source,uv).rgb, c=lin(original);
      vec3 lms=pow(max(vec3(dot(c,vec3(.4122214708,.5363325363,.0514459929)),
        dot(c,vec3(.2119034982,.6806995451,.1073969566)),
        dot(c,vec3(.0883024619,.2817188376,.6299787005))),vec3(0.)),vec3(1./3.));
      float L=clamp(dot(lms,vec3(.2104542553,.793617785,-.0040720468)),0.,1.);
      float t=pow(L,gamma);
      vec3 mapped=texture(ramp,vec2((t*1023.+.5)/1024.,.5)).rgb;
      vec3 result=srgb(mix(c,lin(mapped),strength));
      if(comparison==1)result=original;
      if(comparison==2)result=srgb(rgbToNeutral(L));
      colour=vec4(result,1.);
    }`.replace('void main(){', 'vec3 rgbToNeutral(float L){return vec3(L*L*L);} void main(){')));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniforms = Object.fromEntries(['source','ramp','strength','gamma','comparison'].map(k => [k, gl.getUniformLocation(program,k)]));
  function texture(unit) {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE); return t;
  }
  const sourceTexture = texture(0), rampTexture = texture(1);
  gl.uniform1i(uniforms.source, 0); gl.uniform1i(uniforms.ramp, 1);
  function updatePalette() {
    const rampColours = colours.map((c,i) => i === 0 && $('black').checked ? '#000000' : c);
    const labs = rampColours.map(c => lab(fromHex(c)));
    const pixels = new Uint8Array(1024 * 4);
    for (let i = 0; i < 1024; i++) {
      const x = i / 1023 * (labs.length-1), a = Math.min(labs.length-2,Math.floor(x)), f=x-a;
      const rgb = gamut(labs[a].map((v,j) => v*(1-f) + labs[a+1][j]*f));
      pixels.set([...rgb.map(v => Math.round(v*255)),255], i*4);
    }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,rampTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,1,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    $('ramp').style.background = `linear-gradient(90deg,${rampColours.join(',')})`;
    $('ramp').setAttribute('aria-label', 'Shadows to highlights: ' + rampColours.join(', '));
    draw();
  }
  function showStops() {
    $('stops').replaceChildren();
    colours.forEach((colour, i) => {
      const label=document.createElement('label');label.className='stop';
      const input=document.createElement('input');input.type='color';input.value=colour;
      input.title=`Edit palette colour ${i+1}, at ${i*25}% brightness.`;
      input.setAttribute('aria-label',`Palette colour ${i+1}`);
      const text=document.createElement('span');text.textContent=colour.toUpperCase();
      input.addEventListener('input',()=>{colours[i]=input.value;text.textContent=input.value.toUpperCase();clearPreset();updatePalette();});
      label.append(input,text);$('stops').append(label);
    });
    updatePalette();
  }
  function clearPreset() { $('palette').value='custom'; $('customColourRow').hidden=true; }
  function applyPreset(name) {
    lastPreset=name;
    colours=name==='any'?shades($('baseColour').value):[...presets[name]];
    $('palette').value=name;
    $('customColourRow').hidden=name!=='any';
    showStops();
  }
  function draw() {
    if (!subject || subject instanceof HTMLVideoElement && subject.readyState < 2) return;
    gl.useProgram(program);
    if (sourceDirty || subject instanceof HTMLVideoElement) {
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,sourceTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,subject);
      sourceDirty=false;
    }
    gl.uniform1f(uniforms.strength,Number($('strength').value)/100);
    gl.uniform1f(uniforms.gamma,Number($('gamma').value));
    gl.uniform1i(uniforms.comparison,view==='original'?1:view==='grey'?2:0);
    gl.viewport(0,0,canvas.width,canvas.height);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    if (subject instanceof HTMLVideoElement) {
      $('seek').value=subject.currentTime; $('time').textContent=clock(subject.currentTime);
    }
  }
  function clock(t) { return `${Math.floor(t/60)}:${Math.floor(t%60).toString().padStart(2,'0')}`; }
  function animate() {
    if (drawing) return; drawing=true;
    function frame() {
      draw();
      if (subject instanceof HTMLVideoElement && !subject.paused) requestAnimationFrame(frame);
      else drawing=false;
    }
    requestAnimationFrame(frame);
  }
  function release(media) {
    if (media instanceof HTMLVideoElement) {media.pause();media.removeAttribute('src');media.load();}
  }
  function loadSubject(url, isVideo, name) {
    const generation=++subjectGeneration;release(subject); subject=null;
    $('status').textContent='Loading subject…';$('subjectName').textContent=name;
    $('play').disabled=true;$('seek').disabled=true;$('time').textContent='0:00';
    const media = isVideo ? document.createElement('video') : new Image();
    if(isVideo){media.muted=true;media.playsInline=true;media.loop=true;media.preload='auto';}
    const ready=()=>{
      if(generation!==subjectGeneration){release(media);return;}
      subject=media;const width=media.videoWidth||media.naturalWidth,height=media.videoHeight||media.naturalHeight;
      const scale=Math.min(1,640/Math.max(width,height));canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
      sourceDirty=true;draw();
      $('status').textContent='Palette preview · source detail retained · local processing';
      $('play').disabled=!isVideo;$('play').textContent=isVideo?'Play subject':'Still image';
      $('seek').disabled=!isVideo;$('seek').max=isVideo&&Number.isFinite(media.duration)?media.duration:1;
      if(isVideo){media.addEventListener('seeked',draw);media.addEventListener('play',()=>{$('play').textContent='Pause subject';animate();});media.addEventListener('pause',()=>{$('play').textContent='Play subject';draw();});}
    };
    media.addEventListener(isVideo?'loadeddata':'load',ready,{once:true});
    media.addEventListener('error',()=>{if(generation===subjectGeneration)$('status').textContent='This file could not be decoded. Try another local image or video.';},{once:true});
    media.src=url;
  }
  document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{
    view=b.dataset.view;document.querySelectorAll('[data-view]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));draw();
  }));
  $('palette').addEventListener('change',()=>applyPreset($('palette').value));
  $('baseColour').addEventListener('input',()=>{
    $('baseColourValue').textContent=$('baseColour').value.toUpperCase();applyPreset('any');
  });
  $('reverse').addEventListener('click',()=>{colours.reverse();clearPreset();showStops();});
  $('reset').addEventListener('click',()=>{
    $('strength').value=100;$('gamma').value=1;$('black').checked=true;
    $('strengthValue').textContent='100%';$('gammaValue').textContent='1.00';
    applyPreset(lastPreset);
  });
  $('black').addEventListener('change',updatePalette);
  $('strength').addEventListener('input',()=>{$('strengthValue').textContent=$('strength').value+'%';draw();});
  $('gamma').addEventListener('input',()=>{$('gammaValue').textContent=Number($('gamma').value).toFixed(2);draw();});
  $('play').addEventListener('click',()=>{if(subject instanceof HTMLVideoElement){if(subject.paused)subject.play().catch(()=>{$('status').textContent='Playback was blocked. Try Play again.';});else subject.pause();}});
  $('seek').addEventListener('input',()=>{if(subject instanceof HTMLVideoElement)subject.currentTime=Number($('seek').value);});
  $('sample').addEventListener('change',()=>{
    if(subjectURL)URL.revokeObjectURL(subjectURL);subjectURL=null;
    $('subjectFile').value='';loadSubject(`../assets/library-stills/library-${$('sample').value}.jpg`,false,$('sample').selectedOptions[0].textContent);
  });
  $('subjectFile').addEventListener('change',()=>{
    const f=$('subjectFile').files[0];if(!f)return;
    if(subjectURL)URL.revokeObjectURL(subjectURL);subjectURL=URL.createObjectURL(f);
    loadSubject(subjectURL,f.type.startsWith('video/'),f.name);
  });
  $('donorFile').addEventListener('change',()=>{
    const f=$('donorFile').files[0];if(!f)return;
    const generation=++donorGeneration;release(donor);donor=null;
    if(donorURL)URL.revokeObjectURL(donorURL);donorURL=URL.createObjectURL(f);
    const isVideo=f.type.startsWith('video/'),media=isVideo?document.createElement('video'):new Image();
    if(isVideo){media.muted=true;media.playsInline=true;media.preload='auto';}
    $('donorStatus').textContent='Loading donor…';$('donorPanel').hidden=false;
    $('donorMedia').replaceChildren(media);$('donorName').textContent=f.name;$('extract').disabled=true;
    $('donorSeek').disabled=true;
    media.addEventListener(isVideo?'loadeddata':'load',()=>{
      if(generation!==donorGeneration){release(media);return;}
      donor=media;$('extract').disabled=false;$('donorSeek').value=0;
      $('donorSeek').disabled=!isVideo;$('donorSeek').max=isVideo&&Number.isFinite(media.duration)?media.duration:1;
      $('donorStatus').textContent='Choose a frame, then freeze its colours into your palette.';
    },{once:true});
    media.addEventListener('error',()=>{if(generation===donorGeneration)$('donorStatus').textContent='This donor could not be decoded. Try another file.';},{once:true});
    media.src=donorURL;
  });
  $('donorSeek').addEventListener('input',()=>{
    if(donor instanceof HTMLVideoElement){$('extract').disabled=true;donor.currentTime=Number($('donorSeek').value);}
  });
  $('donorMedia').addEventListener('seeked',()=>{$('extract').disabled=false;},true);
  $('extract').addEventListener('click',()=>{
    if(!donor)return;
    try{
      const sample=document.createElement('canvas');sample.width=96;sample.height=54;
      const ctx=sample.getContext('2d',{willReadFrequently:true});
      const w=donor.videoWidth||donor.naturalWidth,h=donor.videoHeight||donor.naturalHeight;
      const scale=Math.min(96/w,54/h);ctx.drawImage(donor,(96-w*scale)/2,(54-h*scale)/2,w*scale,h*scale);
      const data=ctx.getImageData(0,0,96,54).data, histogram=new Map();
      for(let i=0;i<data.length;i+=4){
        if(data[i+3]<128||Math.max(data[i],data[i+1],data[i+2])<18)continue;
        const key=[data[i],data[i+1],data[i+2]].map(v=>Math.min(255,Math.floor(v/16)*16+8)).join(',');
        histogram.set(key,(histogram.get(key)||0)+1);
      }
      const points=[...histogram].map(([key,n])=>({rgb:key.split(',').map(v=>Number(v)/255),n}));
      if(!points.length){$('donorStatus').textContent='This frame is almost black. Choose a brighter frame; your palette has been kept.';return;}
      points.forEach(p=>{p.lab=lab(p.rgb);});points.sort((a,b)=>b.n-a.n);
      const distance=(a,b)=>a.reduce((s,v,i)=>s+(v-b[i])**2,0);
      const centers=[[...points[0].lab]];
      while(centers.length<Math.min(5,points.length)){
        let best=points[0],score=-1;
        for(const p of points){const d=Math.min(...centers.map(c=>distance(c,p.lab)))*Math.sqrt(p.n);if(d>score){score=d;best=p;}}
        centers.push([...best.lab]);
      }
      for(let round=0;round<12;round++){
        const sums=centers.map(()=>[0,0,0,0]);
        for(const p of points){let k=0;for(let j=1;j<centers.length;j++)if(distance(p.lab,centers[j])<distance(p.lab,centers[k]))k=j;
          for(let j=0;j<3;j++)sums[k][j]+=p.lab[j]*p.n;sums[k][3]+=p.n;
        }
        sums.forEach((s,i)=>{if(s[3])centers[i]=s.slice(0,3).map(v=>v/s[3]);});
      }
      centers.sort((a,b)=>a[0]-b[0]);
      // Five uniformly positioned stops in this sketch; production permits 2–8.
      colours=Array.from({length:5},(_,i)=>toHex(gamut(centers[Math.round(i*(centers.length-1)/4)])));
      clearPreset();showStops();
      $('donorStatus').textContent=centers.length<3?'Frozen palette from a limited-colour frame. Try another frame for more variety.':'Five colours frozen. Edit any swatch to refine the look.';
    }catch(error){$('donorStatus').textContent='Could not sample this frame. Choose another local donor.';console.error(error);}
  });
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();if(subject instanceof HTMLVideoElement)subject.pause();$('status').textContent='The graphics context was lost. Reload this design preview to continue.';});
  window.addEventListener('pagehide',()=>{release(subject);release(donor);if(subjectURL)URL.revokeObjectURL(subjectURL);if(donorURL)URL.revokeObjectURL(donorURL);});
  showStops();loadSubject('../assets/library-stills/library-06.jpg',false,'Library portrait');
})();
