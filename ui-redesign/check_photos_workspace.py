"""Independent Photos tab, non-destructive selections and real video mixing."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import threading
from PIL import Image
import launch
from photo_library import PhotoLibrary
from playwright.sync_api import sync_playwright

v1=launch.v1;root=Path(tempfile.mkdtemp(prefix='club-photos-workspace-'))
for folder in ('media','thumbnails','playlists','presets'):(root/folder).mkdir()
ffmpeg=v1.find_working_ffmpeg()
subprocess.run([ffmpeg,'-v','error','-f','lavfi','-i','color=c=blue:size=320x240:rate=24:duration=12',
  '-c:v','libx264','-pix_fmt','yuv420p',str(root/'media'/'background.mp4')],check=True)
(root/'config.json').write_text(json.dumps({'download_dir':str(root/'media')}))
v1.CONFIG_FILE=root/'config.json';v1.THUMB_DIR=root/'thumbnails';v1.PLAYLIST_DIR=root/'playlists'
v1.VIDEO_PRESET_DIR=root/'presets';v1.LIBRARY_ORDER_FILE=root/'order.json'
v1.LIBRARY_CATALOG=v1.LibraryCatalog(root/'catalog.json');v1.VIDEO_CUES=v1.VideoCues(root/'cues')
v1.PHOTOS=PhotoLibrary(root/'photos');launch.SHOW_LIBRARY=launch.ShowLibrary(root/'models.json')
image=Image.new('RGB',(800,600),'red');image.paste('lime',(400,0,800,600));data=io.BytesIO();image.save(data,'PNG')
photo=v1.PHOTOS.ingest(data.getvalue(),'Red wall and green trees.png')
image=Image.new('RGB',(800,600),'magenta');data=io.BytesIO();image.save(data,'PNG');other=v1.PHOTOS.ingest(data.getvalue(),'Another artwork.png')
folder=v1.PHOTOS.folder(photo['id']);before_files=set(p.name for p in folder.iterdir())
original=hashlib.sha256((folder/'imported-original').read_bytes()).hexdigest()
class Output:
    def status(self):return {'connected':False,'fullscreen':False}
v1.MAC_OUTPUT=Output();launch.RedesignHandler.log_message=lambda *args:None
httpd=v1.ThreadedHTTPServer(('127.0.0.1',0),launch.RedesignHandler)
threading.Thread(target=httpd.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{httpd.server_port}';errors=[]
print('FIXTURE',root,flush=True)
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        context=browser.new_context(viewport={'width':1500,'height':1100})
        context.on('page',lambda page:page.on('pageerror',lambda error:errors.append(str(error))))
        editor=context.new_page();editor.goto(origin+'/#photos',wait_until='domcontentloaded')
        editor.locator('#photosFrame').wait_for()
        frame=editor.locator('#photosFrame').element_handle().content_frame()
        frame.wait_for_function('document.querySelectorAll("#photoGrid button").length===2')
        assert len(context.pages)==1
        assert editor.locator('.rd-nav [data-screen=photos]').get_attribute('aria-current')=='page'
        assert not editor.locator('#graffPhotoAccess').count()
        frame.locator(f'#photoGrid [data-photo-id="{photo["id"]}"]').click()
        frame.wait_for_function('(name)=>document.getElementById("photoTitle").textContent===name',arg=photo['name'])
        bounds=frame.locator('#cropCanvas').bounding_box()
        editor.mouse.move(bounds['x']+bounds['width']*.05,bounds['y']+bounds['height']*.05);editor.mouse.down()
        editor.mouse.move(bounds['x']+bounds['width']*.45,bounds['y']+bounds['height']*.95,steps=6);editor.mouse.up()
        frame.locator('#cropName').fill('Red wall detail');frame.locator('#saveCrop').click()
        frame.wait_for_function('document.querySelectorAll("#savedCrops button").length===2')
        assert set(p.name for p in folder.iterdir())==before_files
        assert hashlib.sha256((folder/'imported-original').read_bytes()).hexdigest()==original
        metadata=json.loads((folder/'photo.json').read_text())
        assert len(metadata['selections'])==2 and 'crops' not in metadata
        detail=metadata['selections'][-1];assert detail['photoId']==photo['id'] and detail['rect']['width']<.5
        assert detail['sourceUrl']==photo['url']
        with Image.open(io.BytesIO(v1.PHOTOS.asset_bytes(photo['id'],detail['id']+'.jpg'))) as preview:
            r,g,b=preview.getpixel((preview.width//2,preview.height//2));assert r>g+180
        frame.locator('#photoObject').select_option('sphere')
        # Standalone Photos works after the underlying video is removed.
        editor.evaluate('video.pause();video.removeAttribute("src");video.load();currentFilename=""')
        before_vfx=editor.evaluate('JSON.stringify(vfxState)')
        frame.locator('#photosPlayAlone').click()
        editor.wait_for_function('PhotoPlayback.enabled && !PhotoPlayback.layer.status()')
        assert editor.evaluate('getPhotoLayerState().mode')=='standalone'
        assert editor.evaluate('JSON.stringify(vfxState)')==before_vfx
        assert editor.evaluate('!video.getAttribute("src")')
        frame.locator('#photosPause').click();assert not editor.evaluate('getPhotoLayerState().clock.playing')
        # Every new geometry really renders; a donut retains an open centre.
        for geometry in ('torus','cylinder','capsule'):
            frame.locator('#photoObject').select_option(geometry);frame.locator('#photosPlayAlone').click()
            editor.wait_for_function('!PhotoPlayback.layer.status()')
            stats=editor.evaluate('''()=>{
              const state=getPhotoLayerState();setPhotoLayer({...state,mode:'overlay',clock:{time:0,startedAt:Date.now(),playing:false}});
              const layer=PhotoPlayback.layer;layer.render(640,360);const gl=layer.engine.gl,p=new Uint8Array(640*360*4);
              gl.readPixels(0,0,640,360,gl.RGBA,gl.UNSIGNED_BYTE,p);
              let ink=0;for(let i=0;i<p.length;i+=4)if(p[i+3]>128)ink++;
              return {ink,centre:p[(180*640+320)*4+3],ring:p[(180*640+400)*4+3],error:gl.getError()};
            }''')
            assert stats['ink']>2000 and stats['error']==0,(geometry,stats)
            if geometry=='torus':assert stats['centre']==0 and stats['ring']>200,stats
        frame.locator('#photoObject').select_option('sphere')
        # Play a video, then mix the same selection over it without changing VFX.
        editor.evaluate('showVideo("background.mp4",{type:"cut"});setLoopMode(1)')
        editor.wait_for_function('video.readyState>=2 && !video.paused')
        frame.locator('#photosMixVideo').click()
        editor.wait_for_function('getPhotoLayerState().mode==="overlay" && !PhotoPlayback.layer.status()')
        assert editor.evaluate('JSON.stringify(vfxState)')==before_vfx
        assert editor.evaluate('!video.paused')
        def pixels():
            return editor.evaluate('''()=>{
              const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
              const ctx=canvas.getContext('2d');drawCompositeFrame(canvas,ctx);
              const p=ctx.getImageData(0,0,640,360).data;let red=0,blue=0;
              for(let i=0;i<p.length;i+=4){if(p[i]>p[i+2]+70)red++;if(p[i+2]>p[i]+70)blue++;}
              return {red,blue};
            }''')
        mixed=pixels();assert mixed['red']>2000 and mixed['blue']>30000,mixed
        frame.locator('#photosOpacity').evaluate('(input)=>{input.value=0;input.dispatchEvent(new Event("input",{bubbles:true}));}')
        clear=pixels();assert clear['red']==0 and clear['blue']>mixed['blue'],(clear,mixed)
        frame.locator('#photosOpacity').evaluate('(input)=>{input.value=.6;input.dispatchEvent(new Event("input",{bubbles:true}));}')
        frame.locator('#photosStop').click();assert not editor.evaluate('getPhotoLayerState().enabled')
        assert editor.evaluate('!video.paused')
        # Several selections belong to one original, and existing selections reopen.
        frame.locator('#cropX').fill('10');frame.locator('#cropX').dispatch_event('change')
        frame.locator('#cropName').fill('Second view of the wall');frame.locator('#saveCrop').click()
        frame.wait_for_function('document.querySelectorAll("#savedCrops button").length===3')
        assert set(p.name for p in folder.iterdir())==before_files
        frame.locator(f'#savedCrops [data-crop-id="{detail["id"]}"]').click()
        assert frame.locator('#cropName').input_value()=='Red wall detail'
        frame.locator('#scenePhotoMode').click();frame.locator('#sceneAddDonut').click()
        for geometry in ('cylinder','capsule'):
            frame.locator('#sceneNewGeometry').select_option(geometry);frame.locator('#sceneAddShape').click()
        rows=frame.locator('.scene-object');assert rows.count()==3
        rows.nth(1).get_by_role('button',name='Photo selection for object 2',exact=True).click()
        option=frame.locator(f'.photo-selection-options [data-photo-url="{other["crops"][0]["url"]}"]')
        assert option.locator('img').get_attribute('src').startswith('/photo-selection-thumb/')
        option.locator('img').evaluate('(image)=>image.decode()')
        assert option.locator('img').evaluate('(image)=>image.naturalWidth<=160 && image.naturalWidth>0')
        editor.screenshot(path=str(root/'photo-selection-thumbnails.png'))
        option.click()
        trigger=rows.first.get_by_role('button',name='Photo selection for object 1',exact=True)
        trigger.click();search=frame.get_by_role('searchbox',name='Search photo selections');search.fill('Red wall detail')
        assert frame.locator('.photo-selection-options [role=option]').count()==1
        search.press('ArrowDown');frame.locator('.photo-selection-options [role=option]:focus').press('Enter')
        assert frame.locator('.photo-selection-menu').count()==0
        trigger.click();frame.get_by_role('searchbox',name='Search photo selections').press('Escape')
        assert trigger.evaluate('(button)=>document.activeElement===button')
        rows.nth(1).locator('[data-scene-field=size]').evaluate('(input)=>{input.value=.25;input.dispatchEvent(new Event("input",{bubbles:true}));}')
        frame.locator('#sceneName').fill('Independent Photos scene');frame.locator('#sceneSave').click()
        frame.locator('#photosPlayAlone').click()
        editor.wait_for_function('getPhotoLayerState().settings.photoScene.objects.length===3 && !PhotoPlayback.layer.status()')
        assert editor.evaluate('getPhotoLayerState().settings.photoScene.objects.map(o=>o.geometry)')==['torus','cylinder','capsule']
        assert editor.evaluate('JSON.stringify(vfxState)')==before_vfx
        editor.screenshot(path=str(root/'photos-tab.png'))
        # Video VFX can be enabled separately while Photos remains mixed over it.
        editor.evaluate('setVfxState({enabled:true,scene:4,baseEnabled:true,logoEnabled:false})')
        vfx_enabled=editor.evaluate('JSON.stringify(vfxState)')
        frame.locator('#photosMixVideo').click();assert editor.evaluate('JSON.stringify(vfxState)')==vfx_enabled
        editor.evaluate('addCurrentViewAtPlayhead()')
        editor.wait_for_function('plPlaylist.entries.length===1 && plPlaylist.entries[0].cues[0].photoLayer.enabled')
        saved_layer=editor.evaluate('plPlaylist.entries[0].cues[0].photoLayer')
        assert saved_layer['mode']=='overlay' and saved_layer['settings']['photoScene']['objects'][1]['size']==.25
        editor.evaluate('''async()=>{const r=await fetch('/api/playlist/photos-layer',{method:'POST',body:JSON.stringify(plPlaylist)});if(!r.ok)throw new Error(await r.text());}''')
        editor.evaluate('controlPhotoLayer("stop");loadPlaylistBySlug("photos-layer")')
        editor.wait_for_function('plPlaylist.entries.length===1')
        editor.evaluate('setTimelinePlayhead(2,{transitionPreview:false})')
        editor.wait_for_function('getPhotoLayerState().enabled && !PhotoPlayback.layer.status()')
        assert editor.evaluate('getPhotoLayerState().settings.photoScene.objects.length')==3
        # Clean output renders Photos independently with no video loaded.
        host=context.new_page();host.goto(origin+'/?host=1',wait_until='domcontentloaded')
        host.wait_for_function('typeof setPhotoLayer==="function" && hostClaimed')
        host.evaluate('video.pause();video.removeAttribute("src");video.load();currentFilename=""')
        take=editor.evaluate('previewScene()');take['filename']='';take['photoLayer']={**saved_layer,'mode':'standalone','clock':{'time':2,'startedAt':0,'playing':False}}
        host.evaluate('scene=>runMacCommand({action:"take",scene})',take)
        host.wait_for_function('PhotoPlayback.enabled && !PhotoPlayback.layer.status()')
        assert host.evaluate('!video.getAttribute("src")')
        host.wait_for_function('playoutWrites.then(()=>true)')
        output=context.new_page();output.goto(origin+'/output?monitor=1',wait_until='domcontentloaded')
        output.wait_for_function('typeof setPhotoLayer==="function"')
        output.wait_for_function('PhotoPlayback.enabled && !PhotoPlayback.layer.status()')
        assert output.evaluate('!video.getAttribute("src")')
        assert output.evaluate('PhotoPlayback.layer.render(640,360);PhotoPlayback.layer.engine.gl.getError()')==0
        output.close();host.close();editor.bring_to_front()
        with editor.expect_popup() as opened:editor.evaluate('openVfxController()')
        controller=opened.value;controller.wait_for_function('document.body.dataset.connected==="true"')
        assert controller.locator('#photoMaterialControls').count()==0
        assert controller.locator('#openPhotoStudio').count()==0
        controller.close()
        # Photos records itself; it does not need the VFX Capture controls.
        frame.locator('#photosPlayAlone').click()
        frame.locator('#photosRecordAspect').select_option('portrait');frame.locator('#photosRecordSeconds').fill('1')
        frame.locator('#photosRecord').click()
        frame.wait_for_function('document.getElementById("photosPlaybackStatus").textContent.startsWith("Saved ")',timeout=90000)
        filename=frame.locator('#photosRecording').get_attribute('download');assert filename.startswith('photo_render_9x16_')
        path=root/'media'/filename
        probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=width,height','-of','json',str(path)]))
        assert (probe['streams'][0]['width'],probe['streams'][0]['height'])==(1080,1920)
        pixels_out=subprocess.check_output([ffmpeg,'-v','error','-ss','0.2','-i',str(path),'-vf','scale=108:192','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
        assert sum(sum(pixels_out[i:i+3])>50 for i in range(0,len(pixels_out),3))>300
        editor.set_viewport_size({'width':768,'height':1024});assert editor.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert frame.evaluate('document.documentElement.scrollWidth<=innerWidth')
        editor.screenshot(path=str(root/'photos-tab-ipad.png'))
        assert not errors,errors
        browser.close()
    print('PASS: own Photos tab; coordinate-only multiple selections; standalone without video; transparent video mix/opacity; independent VFX; playlist save/seek; clean output; Photos MP4 export; responsive layout. Artifacts:',root)
finally:
    httpd.shutdown();httpd.server_close()
