"""Exercise palette rendering, authoring and persistence with synthetic media."""
import base64
import io
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'showcase'))
from runtime import fixture
from colour_settings import ColourPalettes

v1,httpd,origin,work=fixture()
media=work/'videos';media.mkdir()
config=json.loads(v1.CONFIG_FILE.read_text());config['download_dir']=str(media);v1.CONFIG_FILE.write_text(json.dumps(config))
v1.COLOUR_PALETTES=ColourPalettes(work/'colour-palettes.json')
for name,source in [('subject.mp4','color=c=gray:size=320x180:rate=12'),('donor.mp4','testsrc2=size=320x180:rate=12')]:
    subprocess.run([v1.find_working_ffmpeg(),'-hide_banner','-loglevel','error','-y','-f','lavfi','-i',source,'-t','4','-c:v','libx264','-pix_fmt','yuv420p',str(media/name)],check=True)
errors=[]
def frame(page):
    encoded=page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawCompositeFrame(c,c.getContext('2d'),false,false,false);return c.toDataURL().split(',')[1]}''')
    return Image.open(io.BytesIO(base64.b64decode(encoded))).convert('RGB')
def pixel(page):return frame(page).getpixel((320,180))
try:
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1440,'height':1050});page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin+'/#prepare',wait_until='domcontentloaded')
    page.wait_for_function('typeof ClubColourUI!=="undefined"&&videoListCache.length===2')
    page.evaluate("showVideo('subject.mp4',{type:'cut'},null,{paused:true})")
    page.wait_for_function('video.readyState>=2&&!video.seeking')
    original=pixel(page);assert max(original)-min(original)<3,original
    page.locator('#colourPalettePanel').evaluate('e=>e.closest("details").open=true')
    assert page.locator('#colourPreset optgroup[label="Colours"] option').count()==21
    assert page.locator('#colourPreset optgroup[label="Metal tones"] option').count()==5
    results={}
    for name in ('gold','blue','red','green','magenta','white','black'):
        page.locator('#colourPreset').select_option(name)
        page.wait_for_function('clones.length===1&&clones[0].width>0')
        results[name]=pixel(page)
    assert results['gold'][0]>results['gold'][1]>results['gold'][2],results
    assert results['blue'][2]>results['blue'][0]+40,results
    assert results['red'][0]>results['red'][2]+40,results
    assert len(set(results.values()))==7,results
    page.locator('#colourPreset').select_option('any');page.locator('#colourBase').fill('#63bf42')
    assert page.evaluate('currentColourGrade.source.base')=='#63bf42'
    page.locator('#colourStrength').fill('0');assert pixel(page)==original
    page.locator('#colourStrength').fill('1')
    page.locator('#colourPreset').select_option('gold')
    page.evaluate("document.getElementById('videoPresetName').value='Gold subject';document.getElementById('videoPresetName').dataset.manual='true';saveCurrentVideoPreset()")
    page.wait_for_function('videoPresetCache.get("subject.mp4")?.length===1')
    saved=json.loads(v1.video_preset_path('subject.mp4').read_text())
    assert saved['presets'][0]['colourGrade']['palette']['name']=='Gold'
    page.evaluate('setColourGrade(null);applyLayoutConfiguration(videoPresetCache.get("subject.mp4")[0])')
    assert page.evaluate('currentColourGrade.palette.name')=='Gold'
    # A frozen palette keeps copied stops and releases its donor decoder.
    page.locator('#colourPalettePanel summary').filter(has_text='Borrow colours').click()
    page.locator('#colourDonor').click();page.locator('#colourDonorPicker .colour-donor-tile[data-filename="donor.mp4"]').click()
    page.wait_for_function('!document.getElementById("colourFreeze").disabled')
    page.locator('#colourDonorSeek').fill('1')
    page.wait_for_function('!document.getElementById("colourFreeze").disabled')
    page.locator('#colourFreeze').click()
    assert page.evaluate('currentColourGrade.source.kind')=='video-frame'
    assert page.locator('#colourPalettePanel video').get_attribute('src') is None
    page.locator('#colourPalettePanel summary').filter(has_text='Save or reload').click()
    page.locator('#colourPalettePanel input[aria-label="Palette name"]').fill('Borrowed test colours')
    page.locator('#colourPalettePanel').get_by_role('button',name='Save palette',exact=True).click()
    page.wait_for_function('document.querySelector("#colourPreset option[value^=\\"saved:\\"]")!==null')
    assert len(v1.COLOUR_PALETTES.read()['palettes'])==1
    # Saving named colours does not publish any private editor state.
    assert not v1.STATE_SNAPSHOT
    page.locator('.rd-nav [data-screen=playlist]').click()
    page.evaluate('''()=>{plPlaylist={name:'Colour test',entries:[{video:'subject.mp4',view:'single',preset:1,loopMode:1,speed:1,zoom:1,panX:0,panY:0,duration:{type:'seconds',value:4},transition:{type:'cut'},colourGrade:ColourSettings.preset('gold'),colourCues:[{at:1,grade:ColourSettings.preset('blue')}]},{video:'subject.mp4',view:'single',preset:1,loopMode:1,speed:1,duration:{type:'seconds',value:4},transition:{type:'cut'}}]};renderPlaylistEntries();return setTimelinePlayhead(.2,{transitionPreview:false});}''')
    assert page.locator('.colour-event').count()==3
    assert pixel(page)==results['gold']
    page.evaluate('()=>setTimelinePlayhead(1.2,{transitionPreview:false})');assert pixel(page)==results['blue']
    page.locator('.colour-event').nth(1).click()
    page.locator('#insColourPreset').select_option('red')
    page.wait_for_function('!video.seeking&&currentColourGrade.palette.name==="Red"')
    assert page.evaluate('plPlaylist.entries[0].colourCues[0].grade.palette.name')=='Red'
    assert page.evaluate('plPlaylist.entries[0].view')=='single'
    page.evaluate('()=>setTimelinePlayhead(2,{transitionPreview:false})');page.locator('#colourCueAdd').click()
    page.wait_for_function('plPlaylist.entries[0].colourCues.length===2')
    page.locator('#insColourPreset').select_option('green');page.wait_for_function('currentColourGrade.palette.name==="Green"&&!video.seeking')
    page.locator('#insColourPanel').get_by_role('button',name='Undo colour',exact=True).click()
    page.wait_for_function('currentColourGrade.palette.name==="Red"&&!video.seeking')
    page.locator('#insColourPanel').get_by_role('button',name='Redo colour',exact=True).click()
    page.wait_for_function('currentColourGrade.palette.name==="Green"&&!video.seeking')
    page.evaluate('()=>setTimelinePlayhead(4.2,{transitionPreview:false})');assert not page.evaluate('currentColourGrade.enabled');assert pixel(page)==original
    page.evaluate('()=>setTimelinePlayhead(.2,{transitionPreview:false})')
    page.evaluate('startPlaylist(.2)')
    page.wait_for_function('plPlaying&&currentColourGrade.palette.name==="Red"',timeout=4000)
    page.wait_for_function('plPlaying&&currentColourGrade.palette.name==="Green"',timeout=4000)
    page.evaluate('stopPlaylist()')
    page.evaluate("plSlug='colour-test';plNameInput.value='Colour test';savePlaylist()")
    page.wait_for_timeout(150)
    playlist=json.loads((work/'playlists/colour-test.json').read_text());assert len(playlist['entries'][0]['colourCues'])==2
    # The still-review path used for transitions evaluates the same colour state.
    page.evaluate('()=>setTimelinePlayhead(.2,{transitionPreview:false})')
    still=page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawTimelineFrame(video,playlistLayoutAt(plPlaylist.entries[0],.2),c);return [...c.getContext('2d').getImageData(320,180,1,1).data].slice(0,3)}''')
    assert tuple(still)==results['gold'],(still,results)
    # A separate clean output page runs only in this isolated Chrome session.
    output=browser.new_page(viewport={'width':640,'height':360});output.on('pageerror',lambda e:errors.append(str(e)))
    output.goto(origin+'/output?monitor=1',wait_until='domcontentloaded')
    grade=page.evaluate("ColourSettings.preset('gold')")
    output.evaluate("g=>{handleOutputCommand({type:'loadVideo',filename:'subject.mp4'});handleOutputCommand({type:'setColourGrade',grade:g});}",grade)
    output.wait_for_function('video.readyState>=2&&clones.length===1&&clones[0].width>0')
    output.wait_for_timeout(150)
    sample=output.evaluate('()=>[...clones[0].getContext("2d").getImageData(clones[0].width/2,clones[0].height/2,1,1).data].slice(0,3)')
    assert tuple(sample)==results['gold'],(sample,results)
    # A real resident engine publishes the copied palette through SSE. Private edits stay private.
    host=browser.new_page();host.on('pageerror',lambda e:errors.append(str(e)))
    host.goto(origin+'/?host=1',wait_until='domcontentloaded');host.wait_for_function('hostClaimed')
    scene=page.evaluate('previewScene()')
    host.evaluate('scene=>runMacCommand({action:"take",scene})',scene)
    output.wait_for_function('currentColourGrade.palette.name==="Gold"')
    page.evaluate("setColourGrade(ColourSettings.preset('blue'))")
    assert output.evaluate('currentColourGrade.palette.name')=='Gold'
    host.evaluate('setColourGrade(null)');output.wait_for_function('!currentColourGrade.enabled&&clones.length===0')
    host.close()
    # All panel layouts reuse one recoloured source; dust applies after mapping.
    page.evaluate("setColourGrade(ColourSettings.preset('gold'))")
    for mode,count in [(0,1),(1,2),(2,3),(3,4),(4,8),(5,6)]:
        page.evaluate('mode=>setViewModeTo(mode)',mode);page.wait_for_function('(n)=>clones.length===n&&clones.every(c=>c.width>0)',arg=count)
        value=pixel(page);assert max(abs(a-b) for a,b in zip(value,results['gold']))<=3,(mode,value)
    page.evaluate('setViewModeTo(0);applyZoomPan(.5,0,0)')
    dust=frame(page);assert dust.getpixel((5,5))==(0,0,0) and dust.getpixel((320,180))==results['gold']
    page.evaluate('applyZoomPan(1,0,0)')
    # Combined VFX and logo retain the colour stage underneath the independent layers.
    page.evaluate("setVfxLogo3d({motion:0,quality:'balanced'});setVfxState({enabled:true,scene:4,baseEnabled:true,logoEnabled:true})")
    page.wait_for_function('vfxEngine?.logoSurfaceReady&&vfxFrameReady')
    assert page.evaluate('ColourSettings.active(currentColourGrade)&&VfxEngine.baseEnabled(vfxState)&&VfxEngine.logoEnabled(vfxState)')
    page.evaluate('setVfxState({enabled:false,baseEnabled:false,logoEnabled:false})')
    # Use the real recorder; intercept conversion so capture files stay in this fixture.
    recording=work/'colour-recording.webm'
    def capture_upload(route):
        recording.write_bytes(route.request.post_data_buffer)
        route.fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True,'filename':'colour-recording-fixture.mp4'}))
    page.route('**/api/convert',capture_upload)
    page.evaluate('startRecording()');page.wait_for_timeout(750)
    with page.expect_response('**/api/convert'):page.evaluate('finalizeRecording()')
    subprocess.run([v1.find_working_ffmpeg(),'-hide_banner','-loglevel','error','-y','-ss','0.2','-i',str(recording),'-frames:v','1',str(work/'recorded-frame.png')],check=True)
    image=Image.open(work/'recorded-frame.png').convert('RGB');recorded=image.getpixel((image.width//2,image.height//2))
    assert max(abs(a-b)for a,b in zip(recorded,results['gold']))<=8,(recorded,results['gold'])
    # Losing the GPU context produces the same palette through the software fallback.
    page.evaluate("window.colourRestore=colourPipeline.gl.getExtension('WEBGL_lose_context');colourRestore.loseContext()")
    page.wait_for_function('colourPipeline.gl===null');fallback=pixel(page)
    assert max(abs(a-b)for a,b in zip(fallback,results['gold']))<=2,(fallback,results)
    page.evaluate('colourRestore.restoreContext()');page.wait_for_function('colourPipeline.gl!==null')
    for width,height in ((1440,1050),(1194,834),(834,1194),(390,844)):
        page.set_viewport_size({'width':width,'height':height})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
    assert not errors,errors
    page.set_viewport_size({'width':1440,'height':1050});page.wait_for_timeout(200);page.screenshot(path=str(work/'colour-playlist.png'))
    browser.close()
    print('PASS colour palettes, arbitrary hues, original parity, look/palette/playlist persistence, donor release, independent timed colour edits, undo/redo, playback, still/capture/output parity, private state and responsive UI.',json.dumps(results),'Artifacts:',work)
finally:
    httpd.shutdown();httpd.server_close()
