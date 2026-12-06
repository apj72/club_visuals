/* Crop authoring and an independent WebGL preview. Apply is always explicit. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('cropCanvas'), ctx = canvas.getContext('2d');
  const cropFrame = document.createElement('canvas'), background = document.createElement('canvas');
  background.width = 800; background.height = 600;
  background.getContext('2d').fillRect(0, 0, 800, 600);
  let photos = [], photo = null, image = null, saved = null, dirty = false, loading = 0;
  let rect = {x: 0, y: 0, width: 1, height: 1}, drag = null, engine = null, poll = null;
  let drawNew = true;
  let pausedTime = 0, rotateStarted = performance.now(), lastRender = 0, stopped = false;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  async function api(path, payload, options = {}) {
    const response = await fetch(path, payload === undefined ? {cache: 'no-store', ...options} : {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload), ...options});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The photo request failed.');
    return data;
  }
  function safe(action, status = 'cropStatus') {
    return async (...args) => { try { await action(...args); } catch (error) { $(status).textContent = error.message; } };
  }
  function changed() {
    dirty = true;
    $('saveCrop').disabled = !photo;
    $('cropStatus').textContent = 'Unsaved selection · Save its name and coordinates with this photo.';
    draw(); refreshMaterial();
  }
  function editor() {
    try {
      const target=window.parent!==window?window.parent:window.opener;
      if(!target||target.closed)return null;
      return typeof target.setPhotoLayer==='function'&&typeof target.getPhotoLayerState==='function'?target:null;
    } catch { return null; }
  }
  const sceneEditor=PhotoSceneEditor.mount({getPhotos:()=>photos,getEditor:editor,
    getCrop:async(persist=true)=>{if(persist&&dirty)await save();return saved;}});
  const playback=PhotoPlaybackControls.mount({getEditor:editor,getSettings:async()=>{
    if(sceneEditor.active)return sceneEditor.getSettings();
    if(!photo)throw new Error('Choose a photo and selection first.');
    if(dirty)await save();
    return {...settings(),photoScene:VfxEngine.normalisePhotoScene(),motion:$('rotatePreview').checked ? .25 : 0,
      startAngle:-180,endAngle:180,animation:{enabled:false},snake:{enabled:false},fly:{enabled:false}};
  }});
  if(new URLSearchParams(location.search).has('embedded'))document.body.classList.add('embedded-photos');
  function renderGallery() {
    $('photoCount').textContent = photos.length;
    $('photoEmpty').hidden = photos.length > 0;
    const query = $('photoSearch').value.trim().toLocaleLowerCase();
    $('photoGrid').replaceChildren();
    for (const item of photos.filter(p => p.name.toLocaleLowerCase().includes(query))) {
      const button = document.createElement('button'), thumb = new Image(), name = document.createElement('span');
      button.type = 'button'; button.dataset.photoId = item.id;
      button.setAttribute('aria-label', 'Select ' + item.name);
      button.setAttribute('aria-pressed', String(photo?.id === item.id));
      thumb.src = item.thumbnail; thumb.alt = ''; thumb.loading = 'lazy'; name.textContent = item.name;
      button.append(thumb, name);
      button.onclick = safe(async () => {
        if (dirty && !confirm('Discard the unsaved selection and choose another photo?')) return;
        await choosePhoto(item);
      });
      $('photoGrid').append(button);
    }
  }
  function renderCrops() {
    $('savedCrops').replaceChildren();
    for (const crop of photo?.crops || []) {
      const button = document.createElement('button'), thumb = new Image();
      button.type = 'button'; button.dataset.cropId = crop.id;
      button.setAttribute('aria-pressed', String(saved?.id === crop.id && !dirty));
      thumb.src = crop.url; thumb.alt = ''; thumb.loading = 'lazy';
      button.append(thumb, document.createTextNode(crop.name));
      button.onclick = () => {
        if (dirty && !confirm('Discard the unsaved selection and open this saved selection?')) return;
        saved = crop; rect = {...crop.rect}; dirty = false;
        drawNew = false; $('drawNewCrop').setAttribute('aria-pressed', 'false');
        $('cropName').value = crop.name; $('cropStatus').textContent = 'Saved selection opened. Adjust it and save another named selection.';
        renderCrops(); draw(); refreshMaterial(); sceneEditor.refreshSources();
      };
      $('savedCrops').append(button);
    }
  }
  async function refreshLibrary() {
    const data = await api('/api/photos');
    photos = data.photos.map(photo=>{const selections=photo.selections||photo.crops||[];return {...photo,selections,crops:selections};});
    $('importStatus').textContent = data.import.message;
    $('importGraff').disabled = !data.apple_photos_available || data.import.state === 'running';
    renderGallery();
    sceneEditor.refreshSources();
    if (photo) {
      photo = photos.find(p => p.id === photo.id) || photo;
      renderCrops();
    } else if (photos.length) await choosePhoto(photos[0]);
    clearTimeout(poll);
    if (data.import.state === 'running' && !stopped) poll = setTimeout(() => refreshLibrary().catch(error => {
      $('importStatus').textContent = error.message + ' Refresh this page to retry.';
    }), 2000);
  }
  async function choosePhoto(item) {
    const token = ++loading;
    const source = new Image();
    source.src = item.url;
    await source.decode();
    if (token !== loading) return;
    photo = item; image = source; saved = item.crops.at(-1) || null;
    rect = saved ? {...saved.rect} : {x: 0, y: 0, width: 1, height: 1}; dirty = false;
    const scale = Math.min(1000 / item.width, 650 / item.height, 1);
    canvas.width = Math.round(item.width * scale); canvas.height = Math.round(item.height * scale);
    $('photoTitle').textContent = item.name;
    $('cropName').value = saved?.name || '';
    $('cropEmpty').hidden = true;
    $('resetCrop').disabled = $('saveCrop').disabled = $('drawNewCrop').disabled = false;
    drawNew = true; $('drawNewCrop').setAttribute('aria-pressed', 'true');
    $('applyPhoto').disabled = false;
    $('cropStatus').textContent = 'Drag a rectangle around the artwork. The selection is stored with the original photo.';
    renderGallery(); renderCrops(); draw(); refreshMaterial(); sceneEditor.refreshSources();
  }
  function draw() {
    if (!image) return;
    const w = canvas.width, h = canvas.height;
    const x = rect.x * w, y = rect.y * h, rw = rect.width * w, rh = rect.height * h;
    ctx.clearRect(0, 0, w, h); ctx.drawImage(image, 0, 0, w, h);
    ctx.fillStyle = '#0009'; ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(x, y, rw, rh); ctx.fill('evenodd');
    ctx.strokeStyle = '#c7f779'; ctx.lineWidth = 2; ctx.strokeRect(x, y, rw, rh);
    ctx.strokeStyle = '#ffffff60'; ctx.lineWidth = 1;
    for (const t of [1/3, 2/3]) {
      ctx.beginPath(); ctx.moveTo(x + rw * t, y); ctx.lineTo(x + rw * t, y + rh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y + rh * t); ctx.lineTo(x + rw, y + rh * t); ctx.stroke();
    }
    ctx.fillStyle = '#c7f779';
    for (const px of [x, x + rw]) for (const py of [y, y + rh]) ctx.fillRect(px - 5, py - 5, 10, 10);
    for (const [key, id] of [['x','cropX'], ['y','cropY'], ['width','cropWidth'], ['height','cropHeight']]) {
      if (document.activeElement !== $(id)) $(id).value = (rect[key] * 100).toFixed(1);
    }
  }
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return {x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1)};
  }
  canvas.onpointerdown = event => {
    if (!image) return;
    const p = point(event), bounds = canvas.getBoundingClientRect();
    let corner = null;
    for (const [name, x, y] of [['nw',rect.x,rect.y],['ne',rect.x+rect.width,rect.y],
      ['sw',rect.x,rect.y+rect.height],['se',rect.x+rect.width,rect.y+rect.height]]) {
      if (Math.abs(p.x - x) * bounds.width < 14 && Math.abs(p.y - y) * bounds.height < 14) corner = name;
    }
    const inside = p.x > rect.x && p.x < rect.x + rect.width && p.y > rect.y && p.y < rect.y + rect.height;
    drag = {start: p, rect: {...rect}, corner, mode: drawNew ? 'draw' : corner ? 'resize' : inside ? 'move' : 'draw'};
    canvas.setPointerCapture(event.pointerId); event.preventDefault();
  };
  canvas.onpointermove = event => {
    if (!drag) return;
    const p = point(event), old = drag.rect;
    if (drag.mode === 'move') {
      rect = {...old, x: clamp(old.x + p.x - drag.start.x, 0, 1 - old.width),
        y: clamp(old.y + p.y - drag.start.y, 0, 1 - old.height)};
    } else {
      const anchor = drag.mode === 'draw' ? drag.start : {
        x: drag.corner.includes('w') ? old.x + old.width : old.x,
        y: drag.corner.includes('n') ? old.y + old.height : old.y};
      let width = Math.abs(p.x - anchor.x), height = Math.abs(p.y - anchor.y);
      if ($('cropAspect').value !== 'free') {
        const ratio = Number($('cropAspect').value) * photo.height / photo.width;
        height = width / ratio;
        const maxHeight = p.y < anchor.y ? anchor.y : 1 - anchor.y;
        if (height > maxHeight) { height = maxHeight; width = height * ratio; }
      }
      if (width < 16 / photo.width || height < 16 / photo.height) return;
      rect = {x: p.x < anchor.x ? anchor.x - width : anchor.x,
        y: p.y < anchor.y ? anchor.y - height : anchor.y, width, height};
    }
    changed();
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    if (drag) { drawNew = false; $('drawNewCrop').setAttribute('aria-pressed', 'false'); }
    drag = null;
  };
  for (const [key, id] of [['x','cropX'], ['y','cropY'], ['width','cropWidth'], ['height','cropHeight']]) {
    $(id).onchange = () => {
      const number = Number($(id).value) / 100;
      if (!Number.isFinite(number) || !photo) return;
      rect[key] = clamp(number, key === 'width' ? 16 / photo.width : key === 'height' ? 16 / photo.height : 0, 1);
      rect.x = Math.min(rect.x, 1 - 16 / photo.width); rect.y = Math.min(rect.y, 1 - 16 / photo.height);
      rect.width = Math.min(rect.width, 1 - rect.x); rect.height = Math.min(rect.height, 1 - rect.y);
      changed();
    };
  }
  $('cropAspect').onchange = () => {
    if (!photo || $('cropAspect').value === 'free') return;
    const ratio = Number($('cropAspect').value) * photo.height / photo.width;
    const cx = rect.x + rect.width/2, cy = rect.y + rect.height/2;
    let width = rect.width, height = width / ratio;
    if (height > 1) { height = 1; width = ratio; }
    rect = {x: clamp(cx-width/2,0,1-width), y: clamp(cy-height/2,0,1-height), width, height}; changed();
  };
  $('drawNewCrop').onclick = () => {
    drawNew = !drawNew; $('drawNewCrop').setAttribute('aria-pressed', String(drawNew));
    $('cropStatus').textContent = drawNew ? 'Drag on the photo to draw a new selection.' : 'Drag inside the crop to move it, or drag a corner to resize.';
  };
  $('resetCrop').onclick = () => {
    rect = {x:0,y:0,width:1,height:1}; $('cropAspect').value = 'free';
    drawNew = true; $('drawNewCrop').setAttribute('aria-pressed', 'true'); changed();
  };
  $('cropName').oninput = () => { if (photo) dirty = true; };

  function settings() {
    const object = $('photoObject').value;
    return {kind: object === 'text' ? 'text' : 'logo', text: $('photoText').value || 'GRAFF',
      backdrop: 'black', skin: 'chrome', roughness: Number($('photoRoughness').value),
      reflection: $('photoMode').value === 'surface' ? .15 : 1.25,
      depth: Number($('photoDepth').value), rotY: Number($('photoRotation').value), rotX: object === 'box' ? -12 : 0,
      scale: Object.hasOwn(PhotoScene.GEOMETRIES,object) ? 1.3 : object === 'text' ? .7 : .48,
      photoSource: {url: saved?.url || '', name: saved?.name || '', mode: $('photoMode').value,
        geometry: Object.hasOwn(PhotoScene.GEOMETRIES,object) ? object : 'branding', repeat: Number($('photoRepeat').value)}};
  }
  function refreshMaterial() {
    if (!photo || !image || !saved) return;
    $('photoTextLabel').hidden = $('photoObject').value !== 'text';
    $('repeatValue').textContent = Number($('photoRepeat').value).toFixed(2) + '×';
    $('roughnessValue').textContent = Number($('photoRoughness').value).toFixed(3);
    const width = rect.width * photo.width, height = rect.height * photo.height;
    const scale = Math.min(2048/width, 2048/height, 1);
    cropFrame.width = Math.max(1, Math.round(width * scale)); cropFrame.height = Math.max(1, Math.round(height * scale));
    cropFrame.getContext('2d').drawImage(image, rect.x*photo.width, rect.y*photo.height, width, height, 0, 0, cropFrame.width, cropFrame.height);
    try {
      engine ||= new VfxEngine($('photoPreview'));
      engine.setLogo3d({...settings(), animation:{enabled:false}, snake:{enabled:false}, fly:{enabled:false},
        motion: 0, startAngle:0, endAngle:0});
      engine.setPhotoPreview(cropFrame);
      $('previewStatus').textContent = (dirty ? 'Live crop preview · unsaved' : 'Saved selection preview') + ' · ' +
        ($('photoMode').value === 'surface' ? 'Artwork follows the object’s surface.' : 'Artwork lights and reflects in chrome.');
    } catch (error) { $('previewStatus').textContent = '3D preview unavailable: ' + error.message; }
  }
  function render(now) {
    if (stopped) return;
    requestAnimationFrame(render);
    if (sceneEditor.active || !engine || now - lastRender < 40) return;
    lastRender = now;
    const time = pausedTime + ($('rotatePreview').checked ? (now - rotateStarted) / 1000 : 0);
    engine.logo3d.rotY = Number($('photoRotation').value) + time * 12;
    try {
      engine.render(background, {enabled:true,scene:6,baseEnabled:false,logoEnabled:true,intensity:1,feedback:0,bass:0,hit:0});
      if (engine.photoError && !engine.photoPreview) $('previewStatus').textContent = engine.photoError;
    } catch (error) { $('previewStatus').textContent = error.message; }
  }
  for (const id of ['photoObject','photoMode','photoText','photoRepeat','photoRoughness','photoDepth','photoRotation']) $(id).oninput = refreshMaterial;
  $('rotatePreview').onchange = () => {
    if (!$('rotatePreview').checked) pausedTime += (performance.now() - rotateStarted) / 1000;
    rotateStarted = performance.now();
  };
  async function save() {
    if (!photo) throw new Error('Choose a photo first.');
    $('saveCrop').disabled = true;
    try {
      const crop = await api('/api/photos/' + photo.id + '/selections', {name:$('cropName').value,rect});
      saved = crop; dirty = false; photo.crops.push(crop); $('cropName').value = crop.name;
      $('cropStatus').textContent = 'Saved selection “' + crop.name + '” with this photo.';
      renderCrops(); refreshMaterial(); sceneEditor.refreshSources();
      return crop;
    } finally { $('saveCrop').disabled = false; }
  }
  $('saveCrop').onclick = safe(save);
  $('applyPhoto').onclick = safe(async () => {
    await playback.play('standalone');
    $('applyStatus').textContent = 'Photos are playing independently. Use Mix over video to combine them with a video.';
  }, 'applyStatus');
  $('importGraff').onclick = safe(async () => {
    $('importGraff').disabled = true;
    try { await api('/api/photos/import-graff', {}); await refreshLibrary(); }
    catch (error) { $('importGraff').disabled = false; throw error; }
  }, 'importStatus');
  $('uploadPhotos').onchange = safe(async event => {
    const files = [...event.target.files];
    let added = 0, failed = 0;
    for (const file of files) {
      $('importStatus').textContent = `Adding ${++added} of ${files.length}…`;
      try {
        await api('/api/photos/upload', undefined, {method:'POST',headers:{'X-Photo-Name':encodeURIComponent(file.name)},body:file});
      } catch (error) { failed++; $('importStatus').textContent = file.name + ': ' + error.message; }
    }
    await refreshLibrary(); event.target.value = '';
    $('importStatus').textContent = `${added-failed} photos added${failed ? '; ' + failed + ' could not be read. For HEIC, use Import Graff from Photos to get JPEG copies.' : '.'}`;
  }, 'importStatus');
  $('photoSearch').oninput = renderGallery;
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(poll); engine?.dispose(); });
  refreshLibrary().catch(error => $('importStatus').textContent = error.message);
  requestAnimationFrame(render);
})();
