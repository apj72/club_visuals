"""Exercise independent pop-out playback in disposable headless Google Chrome."""
import json
from pathlib import Path
import subprocess
import tempfile
import threading
from unittest.mock import patch

import launch
from playwright.sync_api import sync_playwright

v1 = launch.v1
root = Path(tempfile.mkdtemp(prefix='club-library-preview-'))
for folder in ('media', 'thumbnails', 'playlists', 'presets'):
    (root / folder).mkdir()
filename = "preview & ' <b> #%.mp4"
subprocess.run([v1.find_working_ffmpeg(), '-v', 'error', '-f', 'lavfi', '-i',
                'testsrc2=size=320x240:rate=24:duration=5', '-c:v', 'libx264',
                '-pix_fmt', 'yuv420p', str(root / 'media' / filename)], check=True)
(root / 'config.json').write_text(json.dumps({'download_dir': str(root / 'media')}))
v1.CONFIG_FILE = root / 'config.json'
v1.THUMB_DIR = root / 'thumbnails'
v1.PLAYLIST_DIR = root / 'playlists'
v1.VIDEO_PRESET_DIR = root / 'presets'
v1.LIBRARY_ORDER_FILE = root / 'order.json'
v1.LIBRARY_CATALOG = v1.LibraryCatalog(root / 'catalog.json')
v1.VIDEO_CUES = v1.VideoCues(root / 'cues')
launch.SHOW_LIBRARY = launch.ShowLibrary(root / 'models.json')
class Output:
    def status(self): return {'connected': False, 'fullscreen': False}
v1.MAC_OUTPUT = Output()
launch.RedesignHandler.log_message = lambda *args: None
httpd = v1.ThreadedHTTPServer(('127.0.0.1', 0), launch.RedesignHandler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{httpd.server_port}'
errors = []
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True,
            executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            args=['--no-sandbox'])
        context = browser.new_context(viewport={'width': 1440, 'height': 1050})
        context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
        page = context.new_page()
        page.goto(origin + '/#library', wait_until='domcontentloaded')
        card = page.locator('#libraryGrid > .library-item')
        card.wait_for()
        expected_path = str((root / 'media' / filename).resolve())
        assert card.locator('.library-file-path').inner_text() == expected_path
        assert card.locator('.library-file-path b').count() == 0
        page.evaluate('plPlaylist.entries.push({video:videoListCache[0].filename,duration:{mode:"seconds",value:7}})')
        playlist = page.evaluate('JSON.stringify(plPlaylist.entries)')
        with page.expect_popup() as opened:
            card.locator('img').dblclick()
        popup = opened.value
        popup.wait_for_function('document.getElementById("libraryPreviewVideo").currentTime > .15')
        assert popup.locator('#libraryPreviewPath').inner_text() == expected_path
        assert popup.locator('#libraryPreviewTitle').inner_text() == filename
        assert popup.locator('#libraryPreviewTitle b').count() == 0
        assert popup.evaluate('!window.opener')
        assert popup.evaluate('document.getElementById("libraryPreviewVideo").muted')
        assert page.evaluate('JSON.stringify(plPlaylist.entries)') == playlist
        # Native actions are intercepted: QA never opens Finder or another browser.
        reveal_requests = []
        def reveal(route):
            reveal_requests.append(route.request.post_data_json)
            route.fulfill(json={'ok': True})
        context.route('**/api/library/reveal', reveal)
        popup.locator('#libraryPreviewFinder').click()
        popup.wait_for_function('document.getElementById("libraryPreviewFinderStatus").textContent.includes("selected in Finder")')
        popup.close()
        before = page.evaluate('({file:currentFilename,token:videoLoadToken,playlist:JSON.stringify(plPlaylist.entries)})')
        card.get_by_role('button', name='Open in Finder', exact=True).click()
        card.locator('.library-file-status').get_by_text('Video selected in Finder on the Mac.').wait_for()
        assert page.evaluate('({file:currentFilename,token:videoLoadToken,playlist:JSON.stringify(plPlaylist.entries)})') == before
        assert reveal_requests == [{'filename': filename}, {'filename': filename}]
        with page.expect_popup() as opened:
            card.get_by_role('button', name='Play ' + filename + ' in a pop-out window', exact=True).click()
        popup = opened.value
        popup.wait_for_function('document.getElementById("libraryPreviewVideo").currentTime > .15')
        assert page.evaluate('({file:currentFilename,token:videoLoadToken,playlist:JSON.stringify(plPlaylist.entries)})') == before
        popup.set_viewport_size({'width': 390, 'height': 844})
        popup.locator('#libraryPreviewFinder').scroll_into_view_if_needed()
        assert popup.locator('#libraryPreviewFinder').inner_text() == 'Open in Finder'
        assert popup.evaluate('document.documentElement.scrollWidth <= innerWidth')
        popup.screenshot(path=str(root / 'popout-mobile.png'), full_page=True)
        popup.close()
        # Blocked pop-ups offer a real link, without changing the editor.
        page.evaluate('window.open = () => null')
        card.get_by_role('button', name='Play ' + filename + ' in a pop-out window', exact=True).click()
        assert page.locator('#libraryOrderStatus a').get_attribute('href').startswith('/library-preview?filename=')
        page.screenshot(path=str(root / 'library-desktop.png'))
        page.set_viewport_size({'width': 768, 'height': 1024})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.screenshot(path=str(root / 'library-ipad.png'))
        assert not errors, errors
        browser.close()
    print(f'PASS: double-click and button pop-outs autoplay, full paths, Finder requests, isolated controls, blocked popup fallback, safe filenames and responsive layout. Screenshots: {root}')
finally:
    httpd.shutdown()
    httpd.server_close()
