/* One source-colour pass, reused before layout/VFX/capture. Palette ramps or live donor chroma. */
(() => {
  'use strict';
  class ColourPipeline {
    constructor() {
      this.canvas=document.createElement('canvas');this.filtered=document.createElement('canvas');
      this.filterContext=this.filtered.getContext('2d',{willReadFrequently:true});
      this.software=document.createElement('canvas');this.softwareContext=this.software.getContext('2d',{willReadFrequently:true});
      this.status='';this.graphicsStatus='';this.initialised=false;this.gl=null;
      this.fieldCanvas=document.createElement('canvas');this.fieldContext=this.fieldCanvas.getContext('2d',{willReadFrequently:true});
      this.canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();this.gl=null;this.lastSource=null;this.status=this.graphicsStatus='Software colour processing: graphics context lost.';});
      this.canvas.addEventListener('webglcontextrestored',()=>{this.lastSource=null;this.rampKey=null;this.init();});
    }
    init() {
      const gl=this.canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:true,antialias:false});
      this.gl=gl;
      if(!gl){this.status=this.graphicsStatus='Software colour processing: WebGL2 is unavailable.';return;}
      try {
        this.limit=Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE));
        const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;};
        const program=gl.createProgram();
        gl.attachShader(program,shader(gl.VERTEX_SHADER,`#version 300 es
          in vec2 position;out vec2 uv;void main(){uv=position*.5+.5;gl_Position=vec4(position,0.,1.);}`));
        gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`#version 300 es
          precision highp float;in vec2 uv;out vec4 colour;
          uniform sampler2D donor;uniform int fieldMode;uniform float chroma;uniform sampler2D source;uniform sampler2D ramp;uniform sampler2D rampNext;uniform float rampMix;uniform float strength;uniform float gamma;uniform float blackPoint;uniform float whitePoint;
          vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
          vec3 srgb(vec3 c){c=max(c,vec3(0.));return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));}
          vec3 oklab(vec3 c){
            vec3 q=pow(max(vec3(dot(c,vec3(.4122214708,.5363325363,.0514459929)),dot(c,vec3(.2119034982,.6806995451,.1073969566)),dot(c,vec3(.0883024619,.2817188376,.6299787005))),vec3(0.)),vec3(1./3.));
            return vec3(dot(q,vec3(.2104542553,.793617785,-.0040720468)),dot(q,vec3(1.9779984951,-2.428592205,.4505937099)),dot(q,vec3(.0259040371,.7827717662,-.808675766)));
          }
          vec3 labRgb(vec3 c){vec3 q=vec3(c.x+.3963377774*c.y+.2158037573*c.z,c.x-.1055613458*c.y-.0638541728*c.z,c.x-.0894841775*c.y-1.291485548*c.z);q=q*q*q;return vec3(dot(q,vec3(4.0767416621,-3.3077115913,.2309699292)),dot(q,vec3(-1.2684380046,2.6097574011,-.3413193965)),dot(q,vec3(-.0041960863,-.7034186147,1.707614701)));}
          bool inGamut(vec3 c){return all(greaterThanEqual(c,vec3(0.)))&&all(lessThanEqual(c,vec3(1.)));}
          vec3 fitLab(vec3 c){vec3 rgb=labRgb(c);if(inGamut(rgb))return rgb;float low=0.,high=1.;for(int i=0;i<10;i++){float k=(low+high)*.5;if(inGamut(labRgb(vec3(c.x,c.yz*k))))low=k;else high=k;}return clamp(labRgb(vec3(c.x,c.yz*low)),0.,1.);}
          void main(){vec4 pixel=texture(source,uv);vec3 c=lin(pixel.rgb);
            vec3 lms=pow(max(vec3(dot(c,vec3(.4122214708,.5363325363,.0514459929)),dot(c,vec3(.2119034982,.6806995451,.1073969566)),dot(c,vec3(.0883024619,.2817188376,.6299787005))),vec3(0.)),vec3(1./3.));
            float L=clamp(dot(lms,vec3(.2104542553,.793617785,-.0040720468)),0.,1.);
            float t=pow(clamp((L-blackPoint)/(whitePoint-blackPoint),0.,1.),gamma);
            vec3 mapped=texture(ramp,vec2((t*1023.+.5)/1024.,.5)).rgb;
            vec3 next=texture(rampNext,vec2((t*1023.+.5)/1024.,.5)).rgb;
            vec3 target=mix(lin(mapped),lin(next),rampMix);
            if(fieldMode==1){vec3 donorLab=oklab(lin(texture(donor,uv).rgb));target=fitLab(vec3(t,donorLab.yz*chroma));}
            colour=vec4(srgb(mix(c,target,strength)),pixel.a);
          }`));
        gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);this.program=program;
        const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
        const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
        this.uniforms=Object.fromEntries(['source','ramp','rampNext','rampMix','donor','fieldMode','chroma','strength','gamma','blackPoint','whitePoint'].map(k=>[k,gl.getUniformLocation(program,k)]));
        this.textures=[0,1,2,3].map(unit=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
          for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
          for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);return t;});
        gl.uniform1i(this.uniforms.source,0);gl.uniform1i(this.uniforms.ramp,1);gl.uniform1i(this.uniforms.rampNext,2);gl.uniform1i(this.uniforms.donor,3);
        gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,this.textures[3]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([128,128,128,255]));this.status=this.graphicsStatus='';
      }catch(error){this.gl=null;this.status=this.graphicsStatus='Software colour processing: GPU colour pass unavailable.';console.warn(this.status,error);}
    }
    configure(grade){
      if(ColourSettings.fieldMode(grade)&&ColourSettings.active(grade)){
        this.fieldVideo ||= new ColourFieldVideo();this.fieldVideo.configure(grade.source);
      }else if(this.fieldVideo?.filename)this.fieldVideo.release();
    }
    async prepare(grade,seconds=0){
      this.configure(grade);if(!ColourSettings.fieldMode(grade)||!ColourSettings.active(grade))return true;
      const ready=await this.fieldVideo.prepare(grade.source,seconds);this.invalidate();this.status=this.fieldVideo.message||this.graphicsStatus;return ready;
    }
    prepareField(frame,grade,w,h,key){
      if(this.fieldCanvas.width!==w||this.fieldCanvas.height!==h){this.fieldCanvas.width=w;this.fieldCanvas.height=h;this.lastFieldKey=null;}
      if(this.lastFieldKey===key)return;
      const ctx=this.fieldContext;ctx.filter='none';ctx.fillStyle='#808080';ctx.fillRect(0,0,w,h);
      if(frame){const settings=grade.field,scale=Math.max(w/frame.videoWidth,h/frame.videoHeight)*settings.zoom;
        ctx.save();ctx.translate(w/2+settings.panX*w/2,h/2-settings.panY*h/2);ctx.rotate(settings.rotation*Math.PI/180);
        ctx.filter=settings.softness?'blur('+(Math.min(w,h)*settings.softness*.1)+'px)':'none';ctx.drawImage(frame,-frame.videoWidth*scale/2,-frame.videoHeight*scale/2,frame.videoWidth*scale,frame.videoHeight*scale);ctx.restore();
      }
      this.lastFieldKey=key;
    }
    render(source,grade,filter='none',seconds=0,playing=false) {
      this.configure(grade);
      if(!ColourSettings.active(grade))return source;
      if(!this.initialised){this.initialised=true;this.init();}
      const vw=source.videoWidth||source.naturalWidth||source.width,vh=source.videoHeight||source.naturalHeight||source.height;
      if(!vw||!vh)return source;
      const limit=this.gl?this.limit:4096;
      const scale=Math.min(1,limit/Math.max(vw,vh)),w=Math.max(1,Math.round(vw*scale)),h=Math.max(1,Math.round(vh*scale));
      if(this.grade!==grade){this.grade=grade;this.gradeKey=JSON.stringify(grade);}
      const field=ColourSettings.fieldMode(grade),donor=field?this.fieldVideo.frame(grade.source,seconds,playing):null;
      const donorKey=donor?`${this.fieldVideo.generation}:${donor.currentSrc}:${donor.currentTime}:${donor.getVideoPlaybackQuality?.().totalVideoFrames ?? 0}`:'pending';
      this.status=(field?this.fieldVideo.message:'')||this.graphicsStatus;
      const sample=ColourSettings.sample(grade,seconds),mix=sample?.mix || 0;
      const paletteKey=this.gradeKey+(sample?':'+sample.index:'');
      const key=paletteKey+':'+mix.toFixed(5)+(field?':'+donorKey:''),frame=source instanceof HTMLVideoElement?`${source.currentSrc}:${source.currentTime}:${source.getVideoPlaybackQuality?.().totalVideoFrames ?? 0}`:null;
      if(this.lastSource===source&&this.lastFrame===frame&&this.lastKey===key&&this.lastFilter===filter&&this.lastWidth===w&&this.lastHeight===h)return this.gl?this.canvas:this.software;
      if(paletteKey!==this.rampKey){
        const make=colours=>ColourSettings.ramp({...grade,source:{kind:'custom'},palette:{name:grade.palette.name,stops:ColourSettings.stops(colours)}});
        this.ramp=sample?make(sample.a.colours):ColourSettings.ramp(field?{...grade,mode:'palette',source:{kind:'custom'}}:grade);
        this.rampNext=sample?make(sample.b.colours):this.ramp;
        this.rampKey=paletteKey;this.uploadRamp=true;
      }
      let input=source;
      if(filter!=='none'||!this.gl){
        if(this.filtered.width!==w||this.filtered.height!==h){this.filtered.width=w;this.filtered.height=h;}
        this.filterContext.clearRect(0,0,w,h);this.filterContext.filter=filter;this.filterContext.drawImage(source,0,0,w,h);this.filterContext.filter='none';input=this.filtered;
      }
      if(field)this.prepareField(donor,grade,w,h,this.gradeKey+':'+donorKey);
      if(this.gl){
        const gl=this.gl;
        if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
        gl.useProgram(this.program);gl.viewport(0,0,w,h);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.textures[0]);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,input);
        if(this.uploadRamp){
          for(const [unit,pixels]of[[1,this.ramp],[2,this.rampNext]]){
            gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,this.textures[unit]);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,1,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          }
          this.uploadRamp=false;
        }
        gl.uniform1f(this.uniforms.rampMix,mix);gl.uniform1i(this.uniforms.fieldMode,field?1:0);gl.uniform1f(this.uniforms.chroma,field?grade.field.chroma:1);
        if(field){gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,this.textures[3]);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.fieldCanvas);}
        for(const k of ['strength','gamma','blackPoint','whitePoint'])gl.uniform1f(this.uniforms[k],grade[k]);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      }else{
        if(this.software.width!==w||this.software.height!==h){this.software.width=w;this.software.height=h;}
        const pixels=this.filterContext.getImageData(0,0,w,h),d=pixels.data,donorPixels=field?this.fieldContext.getImageData(0,0,w,h).data:null;
        for(let i=0;i<d.length;i+=4){
          const L=ColourSettings.lab([d[i]/255,d[i+1]/255,d[i+2]/255])[0];
          const t=Math.max(0,Math.min(1,(L-grade.blackPoint)/(grade.whitePoint-grade.blackPoint)))**grade.gamma;
          const x=t*1023,a=Math.floor(x),b=Math.min(1023,a+1),f=x-a;
          const fieldRGB=field?ColourSettings.gamut([t,...ColourSettings.lab([donorPixels[i]/255,donorPixels[i+1]/255,donorPixels[i+2]/255]).slice(1).map(v=>v*grade.field.chroma)]):null;
          for(let k=0;k<3;k++){
            const mapped=(this.ramp[a*4+k]*(1-f)+this.ramp[b*4+k]*f)/255;
            const next=(this.rampNext[a*4+k]*(1-f)+this.rampNext[b*4+k]*f)/255;
            const mappedLinear=field?ColourSettings.linear(fieldRGB[k]):ColourSettings.linear(mapped)*(1-mix)+ColourSettings.linear(next)*mix;
            const linear=ColourSettings.linear(d[i+k]/255)*(1-grade.strength)+mappedLinear*grade.strength;
            d[i+k]=Math.round(255*ColourSettings.display(linear));
          }
        }
        this.softwareContext.putImageData(pixels,0,0);
      }
      this.lastSource=source;this.lastFrame=frame;this.lastKey=key;this.lastFilter=filter;this.lastWidth=w;this.lastHeight=h;
      return this.gl?this.canvas:this.software;
    }
    invalidate(){this.lastSource=null;}
    dispose(){this.fieldVideo?.dispose();this.gl?.getExtension('WEBGL_lose_context')?.loseContext();this.lastSource=null;}
  }
  window.ColourPipeline=ColourPipeline;
})();
