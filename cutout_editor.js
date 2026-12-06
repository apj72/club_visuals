/* Standalone private preparation. It never sends a playout command. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id),C=CutoutSettings;
  const source=document.createElement('video'),background=document.createElement('video');
  for(const v of [source,background]){v.muted=true;v.playsInline=true;v.preload='auto';}
  const stage=$('stage'),ctx=stage.getContext('2d'),foreground=document.createElement('canvas'),matte=document.createElement('canvas');
  const fg=foreground.getContext('2d'),maskContext=matte.getContext('2d');
  function fitViewer(){const viewer=$('viewer'),ratio=stage.width/stage.height,width=Math.max(1,Math.min(viewer.clientWidth-2,(viewer.clientHeight-2)*ratio));stage.style.width=width+'px';stage.style.height=width/ratio+'px';}
  new ResizeObserver(fitViewer).observe($('viewer'));
  let project=null,meta=null,dirty=false,time=0,playing=false,sourceRun=0,bgRun=0,pickerTarget='source',videos=[],past=[],future=[],drag=null,selectedHandle=-1,pollTimer=null,job=null,busy=false,sourceReady=false,pointMode=false,outlineMode=false,drawingOutline=false,outlineDraft=[],prompts=[],tracked=null,trackedImage=null,trackedImages=new Map(),trackedOutlines=new Map(),trackTimer=null,promptSaveChain=Promise.resolve();
  const safari=/Safari/.test(navigator.userAgent)&&!/Chrome|Chromium|Edg|Android/.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac|iPad|iPhone/.test(navigator.platform+navigator.userAgent));
  const message=(text,error=false)=>{$('message').textContent=text;$('message').classList.toggle('error',error);};
  async function api(url,data){
    const response=await fetch(url,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    let result;try{result=await response.json();}catch{throw new Error('The server did not return cutout data.');}
    if(!response.ok)throw new Error(result.error||'The cutout request failed.');return result;
  }
  const safe=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(error=>message(error.message,true));
  const click=(id,fn)=>$(id).addEventListener('click',safe(fn));
  function mark(){dirty=true;refresh();}
  function history(){past.push(C.clone(project));if(past.length>80)past.shift();future=[];}
  function edit(fn){if(!project)return;history();fn(project);mark();}
  const length=()=>project?project.source.out-project.source.in:0;
  const frame=()=>project?C.at(project.mask,time):null;
  const asset=(p,name)=>'/cutout-asset/'+p.id+'/'+p.prepared.renderId+'/'+name;
  const trackedMask=(p,index)=>'/cutout-mask/'+p.id+'/'+index+'.png';
  const trackedOutline=(p,index)=>'/cutout-outline/'+p.id+'/'+index+'.png';
  function choice(id,name,text){
    const b=$(id);if(b.dataset.filename===(name||''))return;b.dataset.filename=name||'';b.replaceChildren();
    if(name){const image=new Image();image.src='/thumbnail/'+encodeURIComponent(name);image.alt='';image.addEventListener('error',()=>image.hidden=true);b.append(image);}
    const label=document.createElement('span');label.textContent=name?'Change '+text:'Choose '+text+' video';b.append(label);b.title=name||'Choose by thumbnail';
  }
  function refresh(){
    const exists=!!project,active=job&&['queued','running','cancelling'].includes(job.status),tracking=tracked&&['queued','running','loading','tracking'].includes(tracked.status),key=exists&&project.mask.keyframes.findIndex(k=>Math.abs(k.at-time)<1/60);
    $('emptyViewer').hidden=exists&&sourceReady;$('emptyViewer').textContent=exists?'Loading source preview…':'Choose a source video to begin.';$('projectHeading').textContent=exists?project.name:'Prepare a video cutout';
    for(const id of ['name','sourceIn','sourceOut','shape','feather','opacity','addKeyframe','play','scrub','previousFrame','nextFrame','background','save','prepare'])$(id).disabled=!exists||busy||(id==='prepare'&&(active||tracking||(prompts.length>0&&tracked?.status!=='complete')));
    $('source').disabled=busy;$('newProject').disabled=busy;
    $('undo').disabled=!past.length||busy;$('redo').disabled=!future.length||busy;
    $('removeKeyframe').disabled=!exists||key<=0;
    $('dirty').textContent=!exists?'New project':dirty?'Unsaved changes':`Saved · revision ${project.revision}`;
    $('progress').hidden=!active;$('cancel').hidden=!active;$('cancel').disabled=job?.status==='cancelling';
    if(job){$('progress').value=job.progress;$('jobStatus').textContent=job.message;}
    $('play').textContent=playing?'Pause preview':'Play preview';
    $('drawOutline').disabled=!exists||busy||tracking||!sourceReady;$('drawOutline').textContent=outlineMode?'Drag a loose loop around the subject…':'Draw around subject';
    $('cancelOutline').hidden=!outlineMode;$('outlineReviewLabel').hidden=tracked?.status!=='complete';$('showTrackedOutline').disabled=tracked?.status!=='complete';
    $('selectPerson').disabled=!exists||busy||tracking||!sourceReady;$('selectPerson').textContent=pointMode?'Click a correction in the viewer…':'Add correction click';
    $('clearPrompts').disabled=!exists||busy||tracking||prompts.length===0;
    $('trackPerson').disabled=!exists||busy||prompts.length===0||tracking;
    $('trackFullVideo').disabled=!exists||busy||tracking||!sourceReady||prompts.length===0||!meta||meta.duration>90;
    $('trackFullVideo').title=meta?.duration>90?'Whole-video tracking currently supports clips up to 90 seconds.':`Set Source In to 0 and create a mask through all ${meta?.duration?.toFixed(1)||''} seconds.`;
    $('trackingStatus').textContent=tracked?.message||'Draw a loose loop around one subject in the preview to start.';
    $('trackingStatus').classList.toggle('error',tracked?.status==='failed');$('promptList').replaceChildren();
    prompts.forEach((prompt,index)=>{const b=document.createElement('button'),labels=(prompt.points||[]).map(p=>p.label?'Keep':'Remove');b.textContent=`${prompt.outline?'Drawn outline':[...new Set(labels)].join(' + ')} · ${prompt.time.toFixed(2)}s · ${index+1}`;b.title='Jump to this outline or correction frame.';b.addEventListener('click',()=>seek(prompt.time));$('promptList').append(b);});
    if(!exists)return;
    for(const [id,value]of[['name',project.name],['sourceIn',project.source.in],['sourceOut',project.source.out],['shape',project.mask.type],['feather',project.mask.feather],['opacity',frame().opacity]])if(document.activeElement!==$(id))$(id).value=value;
    $('sourceOut').max=meta?.duration||86400;$('sourceIn').max=Math.max(0,(meta?.duration||86400)-.1);
    $('featherLabel').textContent=(project.mask.feather*100).toFixed(1)+'%';
    $('timeLabel').textContent=time.toFixed(2)+' / '+length().toFixed(2)+'s';$('scrub').max=Math.max(0,length()-1/30);$('scrub').value=time;
    choice('source',project.source.filename,'source');choice('background',project.background,'background');
    $('keyframes').replaceChildren();
    project.mask.keyframes.forEach(k=>{const button=document.createElement('button');button.textContent=k.at.toFixed(2)+'s';button.classList.toggle('active',Math.abs(k.at-time)<1/60);button.title='Seek to this mask keyframe. Drag the handles to edit it.';button.addEventListener('click',()=>seek(k.at));$('keyframes').append(button);});
    const prepared=project.prepared;$('prepared').hidden=!prepared;
    if(prepared){
      const url=asset(project,'foreground.webm'),video=$('preparedVideo');
      if(video.dataset.url!==url){video.dataset.url=url;video.src=url;}
      $('downloadMix').href=asset(project,'mixed.mp4');
      $('preparedInfo').textContent=`${prepared.width} × ${prepared.height} · ${prepared.duration.toFixed(2)}s · prepared revision ${prepared.revision}. `+(dirty||prepared.revision!==project.revision?'The mask has changed: create the effect again to include your edits.':'Transparent foreground ready. Return to Prepare and select it in Cutout overlay.')+' This asset contains the subject with alpha; the selected background does not get baked into it.';
    }
  }
  async function compatible(name,run,which){
    if(!safari)return '/video/'+encodeURIComponent(name);
    for(let i=0;i<420;i++){
      if((which==='source'?sourceRun:bgRun)!==run)return null;
      const result=await api('/api/preview/'+encodeURIComponent(name));if(result.error)throw new Error(result.error);if(result.ready)return result.url;
      message('Preparing a compatible video preview…');await new Promise(resolve=>setTimeout(resolve,500));
    }throw new Error('Preview preparation timed out. Choose the video again.');
  }
  function loaded(video,url){
    return new Promise((resolve,reject)=>{
      let timer;
      const finish=(error)=>{clearTimeout(timer);video.removeEventListener('loadeddata',done);video.removeEventListener('error',fail);error?reject(error):resolve();};
      const done=()=>finish(),fail=()=>finish(new Error('Could not load this video preview.'));
      video.addEventListener('loadeddata',done,{once:true});video.addEventListener('error',fail,{once:true});timer=setTimeout(()=>finish(new Error('The video preview took too long to load.')),20000);
      video.src=url;video.load();
    });
  }
  async function loadSource(){
    const run=++sourceRun,name=project.source.filename;pause();busy=true;sourceReady=false;meta=null;ctx.clearRect(0,0,stage.width,stage.height);refresh();
    try{
      const info=await api('/api/cutouts/probe?filename='+encodeURIComponent(name));if(run!==sourceRun)return;
      const url=await compatible(name,run,'source');if(!url||run!==sourceRun)return;
      await loaded(source,url);if(run!==sourceRun)return;meta=info;sourceReady=true;
      const scale=Math.min(1,1280/Math.max(info.width,info.height));
      stage.width=foreground.width=matte.width=Math.max(2,Math.floor(info.width*scale/2)*2);
      stage.height=foreground.height=matte.height=Math.max(2,Math.floor(info.height*scale/2)*2);
      fitViewer();
      seek(0);
      prompts=[];tracked=null;trackedImages.clear();trackedOutlines.clear();trackedImage=null;
      if(project.id){
        const infoState=await api('/api/cutouts/'+project.id+'/tracking-info');if(run!==sourceRun)return;
        prompts=infoState.prompts||[];tracked=infoState.status?.status&&infoState.status.status!=='idle'?infoState.status:null;
        if(tracked?.status==='complete'&&(infoState.sourceIn!==project.source.in||infoState.sourceOut!==project.source.out))tracked={status:'stale',message:'The source range changed. Track the subject again before preparing this range.'};
        if(['queued','running','loading','tracking'].includes(infoState.status?.status)){tracked=infoState.status;pollTracking(project.id);}
      }
    }finally{if(run===sourceRun){busy=false;refresh();}}
  }
  async function loadBackground(){
    const run=++bgRun; background.pause();background.removeAttribute('src');background.load();
    if(!project?.background)return;
    const url=await compatible(project.background,run,'background');if(!url||run!==bgRun)return;
    await loaded(background,url);if(run!==bgRun)return;background.loop=true;syncBackground();
  }
  function pause(){playing=false;source.pause();background.pause();refresh();}
  function seek(value){if(!project)return;pause();time=Math.max(0,Math.min(Math.max(0,length()-1/30),value));source.currentTime=project.source.in+time;syncBackground();refresh();}
  function syncBackground(){
    if(!project?.background||background.readyState<2||!Number.isFinite(background.duration))return;
    const target=time%background.duration;
    if(!background.seeking&&Math.abs(background.currentTime-target)>(playing?.15:.02))background.currentTime=target;
    if(playing&&background.paused)background.play().catch(error=>message(error.message,true));else if(!playing)background.pause();
  }
  function render(){
    requestAnimationFrame(render);if(!project||!sourceReady||source.readyState<2)return;
    if(playing){
      time=Math.max(0,source.currentTime-project.source.in);
      if(source.currentTime>=project.source.out-.005||source.ended){source.currentTime=project.source.in;time=0;source.play().catch(()=>pause());}
      $('timeLabel').textContent=time.toFixed(2)+' / '+length().toFixed(2)+'s';$('scrub').value=time;
      if(document.activeElement!==$('opacity'))$('opacity').value=frame().opacity;
    }
    syncBackground();
    const w=stage.width,h=stage.height,state=frame(),bg=project.background&&background.readyState>=2;
    ctx.clearRect(0,0,w,h);
    if(bg){const scale=Math.max(w/background.videoWidth,h/background.videoHeight),bw=background.videoWidth*scale,bh=background.videoHeight*scale;ctx.drawImage(background,(w-bw)/2,(h-bh)/2,bw,bh);}
    else if($('reviewBackdrop').value==='checker'){
      const size=24;for(let y=0;y<h;y+=size)for(let x=0;x<w;x+=size){ctx.fillStyle=((x/size+y/size)%2)?'#3a493f':'#26372d';ctx.fillRect(x,y,size,size);}
    }else{ctx.fillStyle=$('reviewBackdrop').value==='white'?'#fff':'#000';ctx.fillRect(0,0,w,h);}
    maskContext.clearRect(0,0,w,h);
    let outlineToDraw=null;
    if(tracked?.status==='complete'){
      const index=Math.min((tracked.frames||1)-1,Math.max(0,Math.round(time*30)));
      trackedImage=trackedImages.get(index)||null;
      for(let ahead=0;ahead<=2&&index+ahead<(tracked.frames||1);ahead++){
        const frameIndex=index+ahead;if(trackedImages.has(frameIndex))continue;
        const image=new Image();trackedImages.set(frameIndex,image);image.onload=()=>{if(frameIndex===index)trackedImage=image;};image.onerror=()=>trackedImages.delete(frameIndex);image.src=trackedMask(project,frameIndex);
      }
      for(let ahead=0;ahead<=2&&index+ahead<(tracked.frames||1);ahead++){
        const frameIndex=index+ahead;if(trackedOutlines.has(frameIndex))continue;
        const image=new Image();trackedOutlines.set(frameIndex,image);image.onerror=()=>trackedOutlines.delete(frameIndex);image.src=trackedOutline(project,frameIndex);
      }
      for(const key of trackedImages.keys())if(key<index-2||key>index+4)trackedImages.delete(key);
      for(const key of trackedOutlines.keys())if(key<index-2||key>index+4)trackedOutlines.delete(key);
      if(trackedImage?.complete&&trackedImage.naturalWidth){maskContext.globalAlpha=state.opacity;maskContext.drawImage(trackedImage,0,0,w,h);maskContext.globalAlpha=1;}
      outlineToDraw=trackedOutlines.get(index)||null;
    }else{maskContext.fillStyle=`rgba(255,255,255,${state.opacity})`;maskContext.filter=project.mask.feather?`blur(${project.mask.feather*Math.min(w,h)}px)`:'none';C.path(maskContext,project.mask.type,state.points,w,h);maskContext.fill();maskContext.filter='none';}
    fg.clearRect(0,0,w,h);fg.globalCompositeOperation='source-over';fg.drawImage(source,0,0,w,h);fg.globalCompositeOperation='destination-in';fg.drawImage(matte,0,0);fg.globalCompositeOperation='source-over';ctx.drawImage(foreground,0,0);
    if($('showTrackedOutline').checked&&outlineToDraw?.complete&&outlineToDraw.naturalWidth)ctx.drawImage(outlineToDraw,0,0,w,h);
    if($('showHandles').checked&&!tracked){
      C.path(ctx,project.mask.type,state.points,w,h);ctx.strokeStyle='#8bffca';ctx.lineWidth=2*w/Math.max(1,stage.clientWidth);ctx.stroke();
      state.points.forEach(([x,y],i)=>{ctx.beginPath();ctx.arc(x*w,y*h,6*w/Math.max(1,stage.clientWidth),0,Math.PI*2);ctx.fillStyle=i===selectedHandle?'#fce570':'#6bffc6';ctx.fill();ctx.strokeStyle='#103025';ctx.stroke();});
    }
    renderPrompts();
  }
  function position(event){const box=stage.getBoundingClientRect();return [C.clamp((event.clientX-box.x)/box.width),C.clamp((event.clientY-box.y)/box.height)];}
  function persistPrompts(){
    if(!project?.id)return Promise.resolve();
    const ident=project.id,snapshot=C.clone(prompts);
    promptSaveChain=promptSaveChain.catch(()=>{}).then(()=>api('/api/cutouts/'+ident+'/track-prompts',{prompts:snapshot,anchor:time})).then(result=>{
      if(project?.id!==ident)return;tracked=result.status.status==='idle'?null:result.status;trackedImages.clear();trackedOutlines.clear();trackedImage=null;refresh();
    }).catch(error=>message(error.message,true));
    return promptSaveChain;
  }
  function completeOutline(){
    drawingOutline=false;
    if(outlineDraft.length<3){outlineDraft=[];message('Draw a larger loop around the subject, then release.',true);return;}
    const stride=Math.max(1,Math.ceil(outlineDraft.length/180)),outline=outlineDraft.filter((_,index)=>index%stride===0);
    if(outline.length<3)outline.push(outlineDraft.at(-1));
    prompts.push({time,outline});outlineDraft=[];outlineMode=false;pointMode=false;
    tracked={status:'stale',message:'Outline saved. Create the subject mask and track it through the clip.'};trackedImages.clear();trackedOutlines.clear();trackedImage=null;
    refresh();persistPrompts();message('Outline saved. Press Create mask & track to generate the subject contour.');
  }
  stage.addEventListener('pointerdown',event=>{
    if(outlineMode&&project&&sourceReady&&!busy&&event.button===0){event.preventDefault();pause();drawingOutline=true;outlineDraft=[position(event)];stage.setPointerCapture(event.pointerId);return;}
    if(pointMode&&project&&sourceReady&&!busy){event.preventDefault();pause();const [x,y]=position(event),label=Number($('promptLabel').value);prompts.push({time,points:[{x,y,label}]});pointMode=false;tracked={status:'stale',message:'Correction click saved. Create the subject mask and track it again.'};trackedImages.clear();trackedOutlines.clear();trackedImage=null;renderPrompts();refresh();persistPrompts();return;}
    if(!project||busy||!$('showHandles').checked||event.button!==0)return;pause();
    const point=position(event),state=frame(),box=stage.getBoundingClientRect();
    const index=state.points.findIndex(([x,y])=>Math.hypot((point[0]-x)*box.width,(point[1]-y)*box.height)<15);
    C.path(maskContext,project.mask.type,state.points,stage.width,stage.height);
    if(index<0&&!maskContext.isPointInPath(point[0]*stage.width,point[1]*stage.height))return;
    history();selectedHandle=index;drag={point,state,index,changed:false};stage.focus({preventScroll:true});stage.setPointerCapture(event.pointerId);event.preventDefault();
  });
  function renderPrompts(){
    ctx.save();ctx.font=`bold ${Math.max(14,stage.width*.025)}px system-ui`;
    prompts.filter(p=>Math.abs(p.time-time)<.08).forEach(prompt=>{
      if(prompt.outline?.length){ctx.beginPath();prompt.outline.forEach(([x,y],i)=>i?ctx.lineTo(x*stage.width,y*stage.height):ctx.moveTo(x*stage.width,y*stage.height));ctx.closePath();ctx.strokeStyle='#ffce58';ctx.lineWidth=Math.max(2,stage.width*.003);ctx.setLineDash([8,5]);ctx.stroke();ctx.setLineDash([]);}
      (prompt.points||[]).forEach(point=>{const x=point.x*stage.width,y=point.y*stage.height;ctx.beginPath();ctx.arc(x,y,Math.max(8,stage.width*.014),0,Math.PI*2);ctx.fillStyle=point.label?'#41f29a':'#ff6572';ctx.fill();ctx.strokeStyle='#102018';ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='#07110c';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(point.label?'+':'−',x,y);});
    });
    if(drawingOutline&&outlineDraft.length>1){ctx.beginPath();outlineDraft.forEach(([x,y],i)=>i?ctx.lineTo(x*stage.width,y*stage.height):ctx.moveTo(x*stage.width,y*stage.height));ctx.strokeStyle='#ffce58';ctx.lineWidth=Math.max(3,stage.width*.004);ctx.stroke();}
    ctx.restore();
  }
  stage.addEventListener('pointermove',event=>{
    if(drawingOutline){const p=position(event),last=outlineDraft.at(-1),box=stage.getBoundingClientRect();if(Math.hypot((p[0]-last[0])*box.width,(p[1]-last[1])*box.height)>3)outlineDraft.push(p);return;}
    if(!drag)return;const p=position(event),state=C.clone(drag.state);
    if(drag.index>=0)state.points[drag.index]=p;
    else{const dx=Math.max(-Math.min(...state.points.map(p=>p[0])),Math.min(1-Math.max(...state.points.map(p=>p[0])),p[0]-drag.point[0]));const dy=Math.max(-Math.min(...state.points.map(p=>p[1])),Math.min(1-Math.max(...state.points.map(p=>p[1])),p[1]-drag.point[1]));state.points=state.points.map(([x,y])=>[x+dx,y+dy]);}
    project.mask=C.put(project.mask,time,state);drag.changed=true;dirty=true;
  });
  function endDrag(){if(!drag)return;if(!drag.changed)past.pop();drag=null;refresh();}
  stage.addEventListener('pointerup',()=>{if(drawingOutline)completeOutline();endDrag();});
  stage.addEventListener('pointercancel',()=>{if(drawingOutline){drawingOutline=false;outlineDraft=[];}endDrag();});
  stage.addEventListener('dblclick',event=>{
    if(!project||project.mask.type!=='polygon'||!$('showHandles').checked||project.mask.keyframes[0].points.length>=32)return;
    pause();const p=position(event),state=frame(),box=stage.getBoundingClientRect();let best=null;
    state.points.forEach((a,i)=>{const b=state.points[(i+1)%state.points.length],dx=(b[0]-a[0])*box.width,dy=(b[1]-a[1])*box.height;
      const f=C.clamp(((p[0]-a[0])*box.width*dx+(p[1]-a[1])*box.height*dy)/(dx*dx+dy*dy||1));const distance=Math.hypot((a[0]+(b[0]-a[0])*f-p[0])*box.width,(a[1]+(b[1]-a[1])*f-p[1])*box.height);
      if(!best||distance<best.distance)best={i,f,distance};});
    if(best.distance>20)return;
    edit(g=>g.mask.keyframes.forEach(k=>{const a=k.points[best.i],b=k.points[(best.i+1)%k.points.length];k.points.splice(best.i+1,0,[a[0]+(b[0]-a[0])*best.f,a[1]+(b[1]-a[1])*best.f]);}));selectedHandle=best.i+1;
  });
  document.addEventListener('keydown',event=>{
    if(!['Delete','Backspace'].includes(event.key)||/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)||$('videoPicker').open||!project||!$('showHandles').checked)return;
    if(project.mask.type==='polygon'&&selectedHandle>=0&&project.mask.keyframes[0].points.length>3){event.preventDefault();edit(g=>g.mask.keyframes.forEach(k=>k.points.splice(selectedHandle,1)));selectedHandle=-1;}
  });
  function hasEdits(){return !dirty||confirm('Discard unsaved cutout changes? Save the project first to keep them.');}
  async function selectVideo(name){
    if(pickerTarget==='source'){
      if(project&&!hasEdits())return;
      if(project&&!dirty&&!confirm('Start a new mask for this source? The saved project will remain in Saved cutouts.'))return;
      const info=await api('/api/cutouts/probe?filename='+encodeURIComponent(name));
      project={version:1,name:'New cutout',source:{filename:name,in:0,out:Math.min(5,info.duration)},mask:C.defaults(),background:null};dirty=true;past=[];future=[];job=null;clearTimeout(pollTimer);selectedHandle=-1;
      await loadSource();await loadBackground();message('Drag the mask handles, then move through the clip to add keyframes.');
    }else{edit(g=>g.background=name);await loadBackground();}
    refresh();
  }
  function picker(){
    const term=$('videoSearch').value.trim().toLowerCase(),selected=pickerTarget==='source'?project?.source.filename:project?.background;
    const matches=videos.filter(v=>!term||JSON.stringify([v.filename,v.catalog||{}]).toLowerCase().includes(term));$('videoGrid').replaceChildren();$('videoCount').textContent=matches.length+' videos · choose a thumbnail';
    for(const v of matches){const button=document.createElement('button'),image=new Image();button.title=v.filename;button.setAttribute('aria-label','Choose '+v.filename);button.setAttribute('aria-pressed',String(v.filename===selected));button.dataset.filename=v.filename;image.src='/thumbnail/'+encodeURIComponent(v.filename);image.alt='';image.loading='lazy';button.append(image);button.addEventListener('click',safe(async()=>{$('videoPicker').close();await selectVideo(v.filename);}));$('videoGrid').append(button);}
    if(!matches.length){const p=document.createElement('p');p.textContent='No matching videos. Try another search.';$('videoGrid').append(p);}
  }
  async function openPicker(target){pickerTarget=target;videos=await api('/api/videos');videos.sort((a,b)=>(b.modified||0)-(a.modified||0));$('pickerTitle').textContent='Choose '+target+' video';$('videoSearch').value='';picker();$('videoPicker').showModal();$('videoSearch').focus();}
  click('source',()=>openPicker('source'));click('background',()=>openPicker('background'));click('closePicker',()=>$('videoPicker').close());$('videoSearch').addEventListener('input',picker);
  click('drawOutline',()=>{if(!project||!sourceReady)return;outlineMode=true;pointMode=false;drawingOutline=false;outlineDraft=[];stage.focus({preventScroll:true});refresh();message('Drag a loose loop around the subject in the preview, then release.');});
  click('cancelOutline',()=>{outlineMode=false;drawingOutline=false;outlineDraft=[];refresh();message('Outline drawing cancelled.');});
  click('selectPerson',()=>{if(!project||!sourceReady)return;outlineMode=false;pointMode=true;$('selectPerson').textContent='Click a correction in the viewer…';stage.focus({preventScroll:true});message(Number($('promptLabel').value)?'Click inside the subject to keep them.':'Click background to remove them.');});
  click('clearPrompts',()=>{if(!confirm('Clear the drawn outline and correction clicks? This returns to the manual mask.'))return;prompts=[];tracked=null;trackedImages.clear();trackedOutlines.clear();trackedImage=null;clearTimeout(trackTimer);refresh();persistPrompts();});
  async function startTracking(){
    if(!project||!prompts.length)return;pause();busy=true;refresh();
    try{if(dirty||!project.id)await save();await promptSaveChain;tracked=await api('/api/cutouts/'+project.id+'/track',{prompts,anchor:time});trackedImages.clear();trackedOutlines.clear();trackedImage=null;refresh();pollTracking(project.id);}
    finally{busy=false;refresh();}
  }
  click('trackPerson',startTracking);
  click('trackFullVideo',async()=>{
    if(!project||!meta||!prompts.length)return;
    if(meta.duration>90)throw new Error('Whole-video tracking currently supports clips up to 90 seconds.');
    pause();busy=true;refresh();
    try{
      const offset=project.source.in;
      edit(g=>{g.source.in=0;g.source.out=meta.duration;if(offset>0){const original=g.mask.keyframes;g.mask.keyframes=[{...C.clone(original[0]),at:0},...original.map(k=>({...C.clone(k),at:k.at+offset}))];}});
      prompts=prompts.map(prompt=>({...prompt,time:prompt.time+offset}));
      time=Math.min(time+offset,meta.duration-1/30);seek(time);
      await promptSaveChain;
      await startTracking();
    }finally{busy=false;refresh();}
  });
  async function pollTracking(ident){
    clearTimeout(trackTimer);if(project?.id!==ident)return;
    try{const status=await api('/api/cutouts/'+ident+'/tracking-status');if(project?.id!==ident)return;tracked=status;
      if(status.status==='complete'){trackedImages.clear();trackedOutlines.clear();trackedImage=null;}refresh();
      if(['queued','running','loading','tracking'].includes(status.status))trackTimer=setTimeout(()=>pollTracking(ident),600);
    }catch(error){message(error.message,true);trackTimer=setTimeout(()=>pollTracking(ident),2000);}
  }
  $('videoPicker').addEventListener('close',()=>$(pickerTarget).focus());
  click('clearBackground',async()=>{if(!project)return;edit(g=>g.background=null);await loadBackground();});
  click('newProject',()=>{if(!hasEdits())return;pause();sourceRun++;bgRun++;source.removeAttribute('src');source.load();background.removeAttribute('src');background.load();project=null;meta=null;dirty=false;past=[];future=[];prompts=[];tracked=null;trackedImages.clear();trackedOutlines.clear();trackedImage=null;outlineMode=false;drawingOutline=false;outlineDraft=[];clearTimeout(pollTimer);clearTimeout(trackTimer);job=null;ctx.clearRect(0,0,stage.width,stage.height);$('prepared').hidden=true;$('preparedVideo').pause();refresh();});
  click('play',async()=>{if(playing){pause();return;}if(!project||source.readyState<2)throw new Error('Choose a loaded source video first.');if(source.currentTime>=project.source.out-1/30)seek(0);await source.play();playing=true;syncBackground();refresh();});
  click('previousFrame',()=>seek(C.snap(time-1/30)));click('nextFrame',()=>seek(C.snap(time+1/30)));$('scrub').addEventListener('input',()=>seek(Number($('scrub').value)));
  click('addKeyframe',()=>{pause();edit(g=>g.mask=C.put(g.mask,time,frame()));});
  click('removeKeyframe',()=>{pause();edit(g=>g.mask.keyframes=g.mask.keyframes.filter(k=>k.at===0||Math.abs(k.at-time)>=1/60));});
  $('name').addEventListener('change',()=>edit(g=>g.name=$('name').value.trim()||'New cutout'));
  for(const id of ['sourceIn','sourceOut'])$(id).addEventListener('change',()=>{
    if(!project)return;const start=Number($('sourceIn').value),end=Number($('sourceOut').value),duration=end-start;
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>(meta?.duration||0)+.001||duration<.1||duration>90){message('Choose an In/Out range inside the source, between 0.1 and 90 seconds.',true);$(id).value=id==='sourceIn'?project.source.in:project.source.out;return;}
    edit(g=>{g.source.in=start;g.source.out=end;g.mask.keyframes=g.mask.keyframes.filter(k=>k.at<=duration);});
    prompts=prompts.filter(prompt=>prompt.time<=duration);tracked=prompts.length?{status:'stale',message:'The source range changed. Track the subject again before preparing this range.'}:null;
    trackedImages.clear();trackedOutlines.clear();trackedImage=null;seek(Math.min(time,duration-1/30));refresh();
  });
  $('shape').addEventListener('change',()=>{if(!project)return;const type=$('shape').value;if(!confirm('Replace the current mask and its keyframes with a '+type+'? You can Undo this edit.')){$('shape').value=project.mask.type;return;}pause();edit(g=>g.mask=C.defaults(type));selectedHandle=-1;});
  for(const id of ['feather','opacity'])$(id).addEventListener('change',()=>{const value=Number($(id).value);pause();edit(g=>{if(id==='feather')g.mask.feather=value;else g.mask=C.put(g.mask,time,{...frame(),opacity:value});});});
  for(const [id,from,to]of[['undo',()=>past,()=>future],['redo',()=>future,()=>past]])click(id,async()=>{if(!from().length)return;pause();to().push(C.clone(project));const old=from().pop(),identity={id:project.id,revision:project.revision,prepared:project.prepared},previous=project;project={...old,...identity};dirty=true;time=Math.min(time,length()-1/30);refresh();if(previous.source.filename!==project.source.filename)await loadSource();else seek(time);if(previous.background!==project.background)await loadBackground();});
  async function save(){
    if(!project)throw new Error('Choose a source video first.');
    const before=JSON.stringify(project),result=await api('/api/cutouts',project);
    if(JSON.stringify(project)!==before){project.id=result.id;project.revision=result.revision;dirty=true;}else{project=result;dirty=false;}
    refresh();await listProjects();await persistPrompts();message('Mask project saved. Original media and live output are unchanged.');return result;
  }
  click('save',async()=>{if(busy)return;busy=true;refresh();try{await save();}finally{busy=false;refresh();}});
  click('prepare',async()=>{pause();busy=true;refresh();try{if(dirty||!project.id)await save();job=await api('/api/cutouts/'+project.id+'/prepare',{revision:project.revision});refresh();poll(project.id);}finally{busy=false;refresh();}});
  click('cancel',async()=>{job=await api('/api/cutouts/'+project.id+'/cancel',{});refresh();});
  async function poll(ident){
    clearTimeout(pollTimer);if(project?.id!==ident)return;
    try{const state=await api('/api/cutouts/'+ident+'/status');if(project?.id!==ident)return;job=state;
      if(job.status==='complete'){
        const latest=await api('/api/cutouts/'+ident);if(project?.id!==ident)return;project.prepared=latest.prepared;refresh();await listProjects();
      }else{refresh();if(['queued','running','cancelling'].includes(job.status))pollTimer=setTimeout(()=>poll(ident),700);}
    }catch(error){message(error.message,true);if(project?.id===ident)pollTimer=setTimeout(()=>poll(ident),2000);}
  }
  async function listProjects(){
    const list=await api('/api/cutouts');$('projects').replaceChildren();
    if(!list.length){const p=document.createElement('p');p.textContent='Saved mask projects will appear here.';$('projects').append(p);}
    for(const p of list){
      const row=document.createElement('div');row.className='project-row';row.dataset.project=p.id;
      const image=new Image();image.alt='';image.loading='lazy';
      const sourceThumb='/thumbnail/'+encodeURIComponent(p.source.filename);
      image.src=p.prepared?asset(p,'thumbnail.png'):sourceThumb;
      image.addEventListener('error',()=>{if(image.src.includes('/cutout-asset/'))image.src=sourceThumb;else image.hidden=true;});
      const text=document.createElement('span');text.className='project-name';text.textContent=p.name;
      const failure=p.job?.status==='failed'?p.job:p.tracking?.status==='failed'?p.tracking:null;
      const small=document.createElement('small');small.textContent=failure?'Failed · '+(failure.message||'needs attention'):p.prepared?'Prepared · revision '+p.prepared.revision:'Mask project';small.title=failure?.message||'';text.append(small);
      const actions=document.createElement('div');actions.className='project-actions';
      const open=document.createElement('button');open.textContent='Open';open.title='Open this cutout project to edit its source, mask and tracking.';open.addEventListener('click',safe(async()=>{if(!hasEdits())return;const loaded=await api('/api/cutouts/'+p.id);project=loaded;dirty=false;past=[];future=[];job=null;clearTimeout(pollTimer);await loadSource();await loadBackground();refresh();poll(p.id);}));
      const rename=document.createElement('button');rename.textContent='Rename';rename.title='Rename this saved cutout.';rename.addEventListener('click',safe(async()=>{if(project?.id===p.id&&!hasEdits())return;const name=prompt('Cutout name',p.name);if(name===null||name.trim()===p.name)return;const updated=await api('/api/cutouts/'+p.id+'/rename',{name});if(project?.id===p.id){project=updated;dirty=false;refresh();}await listProjects();message('Cutout renamed.');}));
      const remove=document.createElement('button');remove.textContent='Delete';remove.title='Delete this saved cutout, its tracked masks and prepared assets.';remove.addEventListener('click',safe(async()=>{if(!confirm(`Delete “${p.name}” and all its saved masks and prepared assets? This cannot be undone.`))return;if(project?.id===p.id&&!hasEdits())return;await api('/api/cutouts/'+p.id+'/delete',{});if(project?.id===p.id){pause();sourceRun++;bgRun++;clearTimeout(pollTimer);clearTimeout(trackTimer);source.removeAttribute('src');source.load();background.removeAttribute('src');background.load();project=null;meta=null;dirty=false;past=[];future=[];prompts=[];tracked=null;trackedImages.clear();trackedOutlines.clear();trackedImage=null;job=null;ctx.clearRect(0,0,stage.width,stage.height);$('prepared').hidden=true;$('preparedVideo').pause();refresh();}await listProjects();message('Cutout deleted.');}));
      actions.append(open,rename,remove);row.append(image,text,actions);$('projects').append(row);
    }
  }
  click('reloadProjects',listProjects);
  click('importMix',async()=>{if(!project?.prepared)return;const button=$('importMix');button.disabled=true;try{const result=await api('/api/cutouts/'+project.id+'/import',{renderId:project.prepared.renderId});message(result.added?'Mixed video added. Return to Library and use Reload library to see it.':'This prepared mix is already in the library.');}finally{button.disabled=false;}});
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
  window.addEventListener('pagehide',()=>{sourceRun++;bgRun++;clearTimeout(pollTimer);source.pause();background.pause();});
  window.CutoutStudio={get project(){return project;},get time(){return time;},get job(){return job;},seek};
  refresh();render();safe(listProjects)();
})();
