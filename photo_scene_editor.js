/* Multi-object photo scenes, authored privately and applied explicitly. */
(() => {
  'use strict';
  function mount({getPhotos,getCrop,getEditor}) {
    const root=document.getElementById('sceneEditor');
    root.innerHTML=`<div class="section-heading"><div><span class="eyebrow">COMPOSE A MOVING PHOTO SCENE</span><h2>Photo shapes & collisions</h2></div><span id="sceneObjectCount">0 / 24 objects</span></div>
      <div class="scene-load-row"><label>Saved scene<select id="sceneSaved"><option value="">New scene</option></select></label><button id="sceneNew">New scene</button></div>
      <div class="scene-preview"><canvas id="sceneCanvas" width="1280" height="720" aria-label="Bouncing photo scene preview"></canvas></div>
      <div class="scene-transport"><button id="scenePlay" aria-pressed="true">Pause scene</button><button id="sceneRestart">Restart scene</button><label>Preview frame<select id="sceneAspect"><option value="landscape">16:9 · Landscape</option><option value="portrait">9:16 · Portrait</option><option value="square">1:1 · Square</option></select></label><label>Movement speed <output id="sceneSpeedValue">1×</output><input id="sceneSpeed" type="range" min="0.1" max="4" step="0.1" value="1"></label><label class="check"><input id="sceneCollisions" type="checkbox" checked>Objects bounce off each other</label></div>
      <label class="scene-time">Preview time · seconds<input id="sceneTime" type="range" min="0" max="120" step="0.01" value="0"></label>
      <p id="scenePreviewStatus" class="hint" role="status">Add photo shapes to start your scene.</p>
      <div class="scene-add-row"><button id="sceneAddSphere">+ Sphere</button><button id="sceneAddCube">+ Cube</button><button id="sceneAddDonut">+ Donut</button><label>Shape to add<select id="sceneNewGeometry">${Object.entries(PhotoScene.GEOMETRIES).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><button id="sceneAddShape">+ Add shape</button><button id="sceneAddMix">Add 6 different photos</button></div>
      <p class="hint" id="sceneSelectedCrop">Choose a photo in the gallery, then add its saved selection. Use Selections & single object to make another crop.</p>
      <div id="sceneObjects" aria-label="Scene objects"></div>
      <div class="scene-save-row"><label>Scene name<input id="sceneName" type="text" maxlength="100" value="Bouncing Graff"></label><button id="sceneSave">Save scene</button><button id="sceneSaveCopy">Save a copy</button><button id="sceneApply" class="primary">Play scene</button></div>
      <p id="sceneStatus" class="hint" role="status">Your preview is private. Save scenes to reuse them, or apply one to the editor.</p>`;
    const $=id=>document.getElementById(id),clone=value=>JSON.parse(JSON.stringify(value));
    let active=false,scene=PhotoScene.normalise(),savedScene=null,savedScenes=[],dirty=false,engine=null,stopped=false;
    let clock={time:0,startedAt:Date.now(),playing:true},lastFrame=0;
    const source=document.createElement('canvas');source.width=1280;source.height=720;
    source.getContext('2d').fillRect(0,0,source.width,source.height);
    const seconds=()=>VfxEngine.animationSeconds({animationClock:clock});
    const id=()=> 'object_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,9);
    function status(message){$('sceneStatus').textContent=message;}
    function guarded(action){return async(...args)=>{try{await action(...args);}catch(error){status(error.message);}};}
    async function api(path,payload){
      const response=await fetch(path,payload===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save the scene.');return result;
    }
    function resetClock(){clock={time:0,startedAt:Date.now(),playing:clock.playing};}
    function configure(){
      scene.enabled=scene.objects.length>0;
      if(!active||!scene.objects.length)return;
      engine ||= new VfxEngine($('sceneCanvas'));
      engine.setLogo3d({photoScene:scene,photoSource:VfxEngine.normalisePhoto(),backdrop:'black',quality:'balanced',animationClock:clock});
    }
    function changed(rebuild=false){
      dirty=true;resetClock();configure();
      if(rebuild)renderObjects();
      $('sceneSpeedValue').textContent=scene.speed.toFixed(1)+'×';
      status('Scene changed. Save it or use it in the current visual.');
    }
    function cropChoices(select,selected){
      select.replaceChildren();let found=false;
      for(const photo of getPhotos()){
        const group=document.createElement('optgroup');group.label=photo.name;
        for(const crop of photo.crops){const option=new Option(crop.name,crop.url);group.append(option);if(crop.url===selected)found=true;}
        select.append(group);
      }
      if(selected&&!found)select.add(new Option('Saved selection · missing from library',selected));
      select.value=selected;
    }
    function renderObjects(){
      PhotoPicker.close();
      $('sceneObjectCount').textContent=scene.objects.length+' / '+PhotoScene.MAX_OBJECTS+' objects';
      $('sceneObjects').replaceChildren();
      scene.objects.forEach((object,index)=>{
        const row=document.createElement('section');row.className='scene-object';row.dataset.objectId=object.id;
        row.innerHTML=`<div class="scene-object-heading"><strong>Object ${index+1}</strong><button data-scene-action="duplicate" aria-label="Duplicate object ${index+1}">Duplicate</button><button data-scene-action="remove" aria-label="Remove object ${index+1}">Remove</button></div>
          <div class="scene-object-fields"><img alt="" data-scene-thumb><label>Photo / selection<select data-scene-field="photo"></select></label><label>Shape<select data-scene-field="geometry">${Object.entries(PhotoScene.GEOMETRIES).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label><span>Size · <output data-scene-size></output> of frame height</span><input data-scene-field="size" type="range" min="0.04" max="0.4" step="0.01"></label><label>Photo treatment<select data-scene-field="mode"><option value="surface">Surface wrap</option><option value="reflection">Chrome reflection</option></select></label><label>Object speed · ×<input data-scene-field="speed" type="number" min="0.1" max="3" step="0.1"></label><label>Spin · °/s<input data-scene-field="spin" type="number" min="-90" max="90" step="1"></label></div>`;
        const field=name=>row.querySelector(`[data-scene-field="${name}"]`);
        row.querySelector('[data-scene-thumb]').src=object.photoSource.url;
        cropChoices(field('photo'),object.photoSource.url);
        PhotoPicker.mount({select:field('photo'),photos:getPhotos,label:'Photo selection for object '+(index+1)});
        for(const key of ['geometry','size','speed','spin'])field(key).value=object[key];
        field('mode').value=object.photoSource.mode;
        row.querySelector('[data-scene-size]').textContent=Math.round(object.size*100)+'%';
        for(const key of ['photo','geometry','size','mode','speed','spin']){
          const update=()=>{
            if(!field(key).checkValidity()){field(key).reportValidity();return;}
            if(key==='photo'){
              const crop=getPhotos().flatMap(p=>p.crops).find(c=>c.url===field(key).value);
              if(crop){object.photoSource={...object.photoSource,url:crop.url,name:crop.name};row.querySelector('[data-scene-thumb]').src=crop.url;}
            }else if(key==='mode')object.photoSource.mode=field(key).value;
            else object[key]=['size','speed','spin'].includes(key)?Number(field(key).value):field(key).value;
            row.querySelector('[data-scene-size]').textContent=Math.round(object.size*100)+'%';
            changed();
          };
          field(key).addEventListener(key==='size'?'input':'change',update);
        }
        row.querySelector('[data-scene-action="duplicate"]').onclick=()=>{
          if(scene.objects.length>=PhotoScene.MAX_OBJECTS){status('A scene supports up to 24 objects.');return;}
          scene.objects.push({...clone(object),id:id()});changed(true);
        };
        row.querySelector('[data-scene-action="remove"]').onclick=()=>{scene.objects=scene.objects.filter(o=>o.id!==object.id);changed(true);};
        $('sceneObjects').append(row);
      });
      for(const key of ['sceneAddSphere','sceneAddCube','sceneAddDonut','sceneAddShape','sceneAddMix'])$(key).disabled=scene.objects.length>=PhotoScene.MAX_OBJECTS;
      $('sceneSave').disabled=$('sceneSaveCopy').disabled=$('sceneApply').disabled=scene.objects.length===0;
    }
    function add(crop,geometry){
      if(scene.objects.length>=PhotoScene.MAX_OBJECTS)throw new Error('A scene supports up to 24 objects.');
      scene.objects.push({id:id(),geometry,size:.16,speed:1,spin:24,roughness:.18,
        photoSource:{url:crop.url,name:crop.name,mode:'surface',repeat:1}});
    }
    for(const [button,geometry]of [['sceneAddSphere','sphere'],['sceneAddCube','box'],['sceneAddDonut','torus'],['sceneAddShape',null]])$(button).onclick=guarded(async()=>{
      const crop=await getCrop();if(!crop)throw new Error('Choose a photo or saved selection in the gallery first.');add(crop,geometry||$('sceneNewGeometry').value);changed(true);
    });
    $('sceneAddMix').onclick=guarded(()=>{
      const photos=getPhotos().filter(p=>p.crops.length);if(!photos.length)throw new Error('Import photos before adding scene objects.');
      const start=scene.objects.length;
      for(let i=0;i<Math.min(6,PhotoScene.MAX_OBJECTS-start);i++){
        const photo=photos[(start+i)%photos.length],crop=photo.crops.at(-1);add(crop,Object.keys(PhotoScene.GEOMETRIES)[i%Object.keys(PhotoScene.GEOMETRIES).length]);
        scene.objects.at(-1).size=[.12,.18,.15,.22,.16,.14][i];
      }
      changed(true);
    });
    function savedChoices(){
      $('sceneSaved').replaceChildren(new Option('New scene',''),...savedScenes.map(s=>new Option(s.name,s.id)));
      $('sceneSaved').value=savedScene?.id||'';
    }
    function syncGlobals(){
      $('sceneSpeed').value=scene.speed;$('sceneSpeedValue').textContent=scene.speed.toFixed(1)+'×';
      $('sceneCollisions').checked=scene.collisions;
    }
    async function save(copy=false){
      if(!scene.objects.length)throw new Error('Add at least one object to the scene.');
      const name=$('sceneName').value.trim();if(!name)throw new Error('Give this scene a name.');
      const payload={name,scene};
      if(savedScene&&!copy){payload.id=savedScene.id;payload.revision=savedScene.revision;}
      const result=await api('/api/photo-scenes',payload);
      savedScene=result;dirty=false;
      savedScenes=(await api('/api/photo-scenes')).scenes;savedChoices();
      status('Saved “'+result.name+'”. The photo choices, sizes and motion are included.');return result;
    }
    $('sceneSave').onclick=guarded(()=>save());$('sceneSaveCopy').onclick=guarded(()=>save(true));
    $('sceneSaved').onchange=()=>{
      if(dirty&&!confirm('Discard this unsaved scene and open the selected scene?')){savedChoices();return;}
      const selected=savedScenes.find(s=>s.id===$('sceneSaved').value);if(!selected)return;
      savedScene=clone(selected);scene=PhotoScene.normalise(selected.scene);dirty=false;
      $('sceneName').value=selected.name;syncGlobals();
      resetClock();configure();renderObjects();status('Loaded “'+selected.name+'”.');
    };
    $('sceneNew').onclick=()=>{
      if(dirty&&!confirm('Discard this unsaved scene and start a new one?'))return;
      scene=PhotoScene.normalise();savedScene=null;dirty=false;$('sceneName').value='Bouncing Graff';
      syncGlobals();
      resetClock();savedChoices();renderObjects();status('Choose photos and add objects to your new scene.');
    };
    $('sceneName').oninput=()=>{dirty=true;};
    $('sceneSpeed').oninput=()=>{scene.speed=Number($('sceneSpeed').value);changed();};
    $('sceneCollisions').onchange=()=>{scene.collisions=$('sceneCollisions').checked;changed();};
    $('scenePlay').onclick=()=>{clock={time:seconds(),startedAt:Date.now(),playing:!clock.playing};$('scenePlay').textContent=clock.playing?'Pause scene':'Play scene';$('scenePlay').setAttribute('aria-pressed',String(clock.playing));configure();};
    $('sceneRestart').onclick=()=>{resetClock();configure();};
    $('sceneTime').oninput=()=>{clock={time:Number($('sceneTime').value),startedAt:Date.now(),playing:false};$('scenePlay').textContent='Play scene';$('scenePlay').setAttribute('aria-pressed','false');configure();};
    $('sceneAspect').onchange=()=>{
      const [w,h]={landscape:[1280,720],portrait:[540,960],square:[800,800]}[$('sceneAspect').value];
      source.width=w;source.height=h;source.getContext('2d').fillRect(0,0,w,h);configure();
    };
    $('sceneApply').onclick=guarded(async()=>{
      await window.PhotoControls.play('standalone');
      status('Playing “'+$('sceneName').value+'” in Photos. Use Mix over video to add a video background.');
    });
    function mode(show){
      active=show;root.hidden=!show;document.body.dataset.photoMode=show?'scene':'single';
      $('scenePhotoMode').setAttribute('aria-pressed',String(show));$('singlePhotoMode').setAttribute('aria-pressed',String(!show));
      if(show)configure();
    }
    $('scenePhotoMode').onclick=()=>mode(true);$('singlePhotoMode').onclick=()=>mode(false);
    function render(now){
      if(stopped)return;requestAnimationFrame(render);
      if(!active||now-lastFrame<33)return;lastFrame=now;
      if(!scene.objects.length){const canvas=$('sceneCanvas'),gl=canvas.getContext('webgl2');if(gl){gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);}return;}
      try{
        if(!engine)configure();
        engine.logo3d.animationClock=clock;
        engine.render(source,{scene:6,enabled:true,baseEnabled:false,logoEnabled:true,intensity:1,feedback:0});
        const error=engine.photoSceneStatus(),fit=engine.sceneSimulation?.fit||1;
        $('scenePreviewStatus').textContent=error||`${scene.objects.length} objects · ${seconds().toFixed(1)}s · ${fit<.999?'Sizes scaled together to '+Math.round(fit*100)+'% to fit this frame. Relative sizes are preserved.':'Screen-edge bounce'+(scene.collisions?' + object collisions':'')}`;
        if(document.activeElement!==$('sceneTime')){$('sceneTime').max=Math.max(120,Math.ceil(seconds()));$('sceneTime').value=seconds();}
      }catch(error){$('scenePreviewStatus').textContent='Scene preview unavailable: '+error.message;}
    }
    api('/api/photo-scenes').then(result=>{
      savedScenes=result.scenes;
      if(current?.enabled){
        const matching=savedScenes.find(s=>JSON.stringify(PhotoScene.normalise(s.scene))===JSON.stringify(scene));
        if(matching){savedScene=clone(matching);$('sceneName').value=matching.name;}
      }
      savedChoices();
    }).catch(error=>status(error.message));
    const current=getEditor()?.getPhotoLayerState().settings.photoScene;
    if(current?.enabled){scene=PhotoScene.normalise(current);syncGlobals();mode(true);}
    renderObjects();requestAnimationFrame(render);
    window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
    window.addEventListener('pagehide',()=>{stopped=true;engine?.dispose();});
    return {get active(){return active;},async getSettings(){
      if(!scene.objects.length)throw new Error('Add at least one photo object to the scene.');
      if(dirty||!savedScene)await save();
      return {photoScene:scene,photoSource:VfxEngine.normalisePhoto(),backdrop:'black',quality:'balanced',
        reflectionSource:{filename:'',speed:1},animation:VfxEngine.normaliseAnimation(),snake:VfxEngine.normaliseSnake(),fly:VfxEngine.normaliseFly()};
    },refreshSources(){renderObjects();getCrop(false).then(crop=>{$('sceneSelectedCrop').textContent=crop?'Selected selection: '+crop.name+' · Choose a shape to add it.':'Choose a photo in the gallery to add it.';}).catch(()=>{});}};
  }
  window.PhotoSceneEditor={mount};
})();
