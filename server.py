#!/usr/bin/env python3

import argparse
import json
import hashlib
import math
import os
import re
import subprocess
import sys
import time
import urllib.parse
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from socketserver import ThreadingMixIn
from mac_output import MacOutput
from media_preview import PreviewCache
from library_catalog import LibraryCatalog, CatalogConflict
from video_cues import VideoCues, CueConflict, validate_range
from network_links import ipad_links
import instagram_auth
from capture_library import list_captures, import_capture
from editor_routes import EditorRoutesMixin
from colour_settings import ColourPalettes, validate_grade, validate_entry_colours, validate_clock
from cutout_assets import CutoutAssets
from cutout_routes import CutoutRoutesMixin
from show_library import LibraryConflict
from photo_library import PhotoLibrary
from photo_routes import PhotoRoutesMixin


class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

PORT = 8008
BASE_DIR = Path(__file__).parent
THUMB_DIR = BASE_DIR / "thumbnails"
PLAYLIST_DIR = BASE_DIR / "playlists"
VIDEO_PRESET_DIR = BASE_DIR / "video_presets"
LIBRARY_ORDER_FILE = BASE_DIR / "library_order.json"
LIBRARY_ORDER_LOCK = threading.Lock()
COOKIE_JAR = BASE_DIR / ".cookies.txt"
COOKIE_MAX_AGE = 7 * 24 * 3600
HTML_FILE = BASE_DIR / "index.html"
OUTPUT_FILE = BASE_DIR / "output.html"
EFFECTS_FILE = BASE_DIR / "effects.html"
VFX_CONTROLLER_FILE = BASE_DIR / "vfx.html"
VFX_ENGINE_FILE = BASE_DIR / "vfx_engine.js"
VERSION1_LOGO_FILE = BASE_DIR / "assets" / "version1-logo.png"
VERSION1_HERO_FILE = BASE_DIR / "assets" / "version1-hero.svg"
VERSION1_BUNGEE_FILE = BASE_DIR / "assets" / "Bungee-Regular.ttf"
TEST_FILE = BASE_DIR / "test_layouts.html"
CONFIG_FILE = BASE_DIR / "config.json"
STATE_CLIENTS = []
STATE_LOCK = threading.Lock()
STATE_SNAPSHOT = {}
REMOTE_STATUS = {}
CONTROL_SESSION = {'owner': None, 'seen': 0, 'revoked': set()}
MAC_OUTPUT = MacOutput(BASE_DIR, PORT)
LIBRARY_CATALOG = LibraryCatalog(BASE_DIR / 'library_catalog.json')
VIDEO_CUES = VideoCues(BASE_DIR / 'video_cues')
COLOUR_PALETTES = ColourPalettes(BASE_DIR / 'colour_palettes.json')
PHOTOS = PhotoLibrary(BASE_DIR / 'photos')


def control_status():
    """Called with STATE_LOCK held. A disconnected tablet never locks out the Mac."""
    if time.time() - CONTROL_SESSION['seen'] > 8:
        CONTROL_SESSION['owner'] = None
    return {'owner': CONTROL_SESSION['owner'], 'remote': CONTROL_SESSION['owner'] is not None}


def load_config():
    defaults = {"download_dir": "./downloads"}
    if CONFIG_FILE.exists():
        try:
            data = json.loads(CONFIG_FILE.read_text())
            defaults.update(data)
        except Exception:
            pass
    return defaults


def save_config(config):
    CONFIG_FILE.write_text(json.dumps(config, indent=2))


def get_download_dir():
    raw = load_config()["download_dir"]
    p = Path(raw)
    if not p.is_absolute():
        p = BASE_DIR / p
    return p.resolve()


def source_video_files():
    dl = get_download_dir()
    dl.mkdir(parents=True, exist_ok=True)
    return sorted(
        (f for f in dl.glob("*.mp4") if not f.name.startswith(("instagram_", "facebook_"))),
        key=lambda f: f.stat().st_mtime, reverse=True,
    )


def read_library_order():
    try:
        order = json.loads(LIBRARY_ORDER_FILE.read_text())
        if isinstance(order, list) and all(isinstance(name, str) for name in order):
            return order
    except (OSError, ValueError):
        pass
    return []


def write_library_order(order):
    temp_path = LIBRARY_ORDER_FILE.with_suffix(".json.tmp")
    temp_path.write_text(json.dumps(order, indent=2))
    temp_path.replace(LIBRARY_ORDER_FILE)


def get_instagram_clip_dir():
    raw = load_config().get("instagram_clip_dir", "")
    if not raw:
        return get_download_dir()
    path = Path(raw).expanduser()
    if not path.is_absolute():
        path = BASE_DIR / path
    return path.resolve()


def resolve_video_path(filename):
    safe_name = Path(filename).name
    if safe_name.startswith(("instagram_", "facebook_")):
        clip_path = get_instagram_clip_dir() / safe_name
        if clip_path.is_file():
            return clip_path
    return get_download_dir() / safe_name


def library_video_path(filename):
    """Accept only a source-library filename, never an arbitrary filesystem path."""
    if (not isinstance(filename, str) or not filename or '\x00' in filename
            or Path(filename).name != filename or '/' in filename or '\\' in filename
            or not filename.endswith('.mp4') or filename.startswith(('instagram_', 'facebook_'))):
        raise ValueError('Choose a video in the library')
    path = get_download_dir() / filename
    if not path.is_file():
        raise FileNotFoundError('Video no longer exists in the library. Reload the library.')
    return path.resolve()


def video_preset_path(filename):
    safe_name = Path(filename).name
    digest = hashlib.sha256(safe_name.encode("utf-8")).hexdigest()
    return VIDEO_PRESET_DIR / f"{digest}.json"


def find_working_ffmpeg():
    candidates = [os.environ.get("FFMPEG_PATH"), "ffmpeg", "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg"]
    for candidate in filter(None, candidates):
        try:
            result = subprocess.run([candidate, "-version"], capture_output=True, timeout=5)
            if result.returncode == 0:
                return candidate
        except (OSError, subprocess.TimeoutExpired):
            continue
    return None


LOOP_TRANSITIONS = {"fade", "dissolve", "wipeleft", "wiperight", "slideleft", "slideright", "pixelize", "circleopen"}
PREVIEW_CACHE = PreviewCache(BASE_DIR / '.runtime' / 'ipad-previews', find_working_ffmpeg)
CUTOUTS = CutoutAssets(BASE_DIR / 'cutouts', resolve_video_path, find_working_ffmpeg)


def instagram_conversion_args(path, duration, transition="none", transition_duration=0):
    """Build a 30fps loop with the overlap's midpoint at the file boundary.

    Capture duration + overlap seconds. Replace the overlapping head/tail with
    one transition, then place its second half first and its first half last.
    Independent inputs avoid buffering an entire long capture in a split graph.
    """
    frames = round(duration * 30)
    if transition == "none":
        return ["-i", str(path), "-vf",
                f"fps=30,tpad=stop_mode=clone:stop_duration=1,trim=end_frame={frames},setpts=PTS-STARTPTS"]
    if transition not in LOOP_TRANSITIONS:
        raise ValueError("Invalid loop transition")
    if not math.isfinite(transition_duration) or not 0.1 <= transition_duration <= 10:
        raise ValueError("Transition length must be between 0.1 and 10 seconds")
    overlap = round(transition_duration * 15) * 2
    if overlap * 2 > frames:
        raise ValueError("Transition length must be no more than half the clip length")
    half = overlap // 2
    normalise = "fps=30,tpad=stop_mode=clone:stop_duration=1"
    graph = (
        f"[0:v]{normalise},trim=start_frame={overlap}:end_frame={frames},setpts=PTS-STARTPTS[body];"
        f"[1:v]{normalise},trim=end_frame={overlap + 1},setpts=PTS-STARTPTS[tail];"
        f"[2:v]{normalise},trim=end_frame={overlap + 1},setpts=PTS-STARTPTS[head];"
        f"[tail][head]xfade=transition={transition}:duration={overlap / 30:.9f}:offset=0,"
        f"trim=end_frame={overlap},split[a][b];"
        f"[a]trim=start_frame={half},setpts=PTS-STARTPTS[opening];"
        f"[b]trim=end_frame={half},setpts=PTS-STARTPTS[ending];"
        "[opening][body][ending]concat=n=3:v=1:a=0,format=yuv420p[loop]"
    )
    return ["-i", str(path), "-ss", f"{frames / 30:.9f}", "-i", str(path),
            "-i", str(path), "-filter_complex", graph, "-map", "[loop]"]


COOKIE_REFRESH_LOCK = threading.Lock()
LAST_COOKIE_ERROR = ''


def refresh_cookies(password=None, browser=None, profile=None):
    global LAST_COOKIE_ERROR
    config = load_config()
    browser = browser or config.get('instagram_cookie_browser', 'chrome')
    profile = config.get('instagram_cookie_profile', '') if profile is None else profile
    with COOKIE_REFRESH_LOCK:
        ok, LAST_COOKIE_ERROR = instagram_auth.export_cookies(COOKIE_JAR, browser, profile, password)
        return ok


def get_cookie_args():
    return ['--cookies', str(COOKIE_JAR)] if cookie_status()['fresh'] else None


def cookie_status():
    result = instagram_auth.cookie_status(COOKIE_JAR, COOKIE_MAX_AGE)
    config = load_config()
    result.update(browser=config.get('instagram_cookie_browser', 'chrome'),
                  profile=config.get('instagram_cookie_profile', ''))
    return result


class BaseHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"  {args[0]}")

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path in ("/", "/index.html"):
            self.serve_html()
        elif urllib.parse.urlsplit(self.path).path == "/output":
            self.serve_output()
        elif self.path == "/effects":
            self.serve_effects()
        elif self.path == "/vfx":
            self.serve_vfx_controller()
        elif self.path in ('/colour_settings.js', '/colour_field_video.js', '/colour_pipeline.js', '/colour_controls.js'):
            self.serve_javascript(self.path[1:])
        elif self.path == '/colour_controls.css':
            self.send_asset((BASE_DIR / 'colour_controls.css').read_bytes(), 'text/css')
        elif self.path == '/api/colour-palettes':
            self.send_json_response(COLOUR_PALETTES.read())
        elif self.path == "/effect_catalog.js":
            self.serve_javascript("effect_catalog.js")
        elif self.path == "/vfx_engine.js":
            self.serve_vfx_engine()
        elif self.path == "/transition_engine.js":
            self.serve_transition_engine()
        elif self.path == "/auto_perform.js":
            self.serve_javascript("auto_perform.js")
        elif self.path in ("/source_range.js", "/video_cues.js", "/logo_motion_controls.js", "/video_framing.js", "/control_hints.js"):
            self.serve_javascript(self.path[1:])
        elif self.path == "/remote_control.js":
            self.serve_javascript("remote_control.js")
        elif self.path == '/library_catalog.js':
            self.serve_javascript('library_catalog.js')
        elif self.path == '/library_preview.js':
            self.serve_javascript('library_preview.js')
        elif urllib.parse.urlsplit(self.path).path == '/library-preview':
            self.send_asset((BASE_DIR / 'library_preview.html').read_bytes(), 'text/html; charset=utf-8')
        elif urllib.parse.urlsplit(self.path).path == '/api/library/video':
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                filename = query.get('filename', [''])[0]
                path = library_video_path(filename)
                self.send_json_response({'filename': filename, 'path': str(path),
                                         'finder_available': sys.platform == 'darwin'})
            except ValueError as error:
                self.send_catalog_error(400, str(error))
            except FileNotFoundError as error:
                self.send_catalog_error(404, str(error))
        elif self.path == '/tag_manager.js':
            self.serve_javascript('tag_manager.js')
        elif self.path == '/api/ipad-links':
            self.send_json_response(ipad_links(self.server.server_address[1],
                                               redesigned=True))
        elif self.path == "/api/remote-status":
            with STATE_LOCK:
                status = {role: {**value, "connected": time.time() - value["seen"] < 6}
                          for role, value in REMOTE_STATUS.items()}
                status['control'] = control_status()
            status['window'] = MAC_OUTPUT.status()
            self.send_json_response(status)
        elif self.path == '/api/library-catalog':
            self.send_json_response(LIBRARY_CATALOG.snapshot())
        elif self.path.startswith('/api/preview/'):
            filename = urllib.parse.unquote(self.path[len('/api/preview/'):])
            path = resolve_video_path(filename)
            if not path.is_file():
                self.send_error(404, 'Video not found')
            else:
                result = PREVIEW_CACHE.request(path)
                self.send_json_response({key: value for key, value in result.items() if key != 'path'})
        elif self.path.startswith('/preview-video/'):
            name = urllib.parse.unquote(self.path[len('/preview-video/'):])
            if not re.fullmatch(r'[0-9a-f]{64}\.mp4', name):
                self.send_error(404)
            else:
                self.serve_media_file(PREVIEW_CACHE.directory / name)
        elif self.path == "/auto_audio_worklet.js":
            self.serve_javascript("auto_audio_worklet.js")
        elif self.path == '/camera_motion.js':
            self.serve_javascript('camera_motion.js')
        elif self.path == '/reflection_video.js':
            self.serve_javascript('reflection_video.js')
        elif self.path == "/assets/version1-logo.png":
            self.serve_version1_logo()
        elif self.path == "/assets/version1-hero.svg":
            self.serve_version1_hero()
        elif self.path == "/assets/Bungee-Regular.ttf":
            self.serve_version1_bungee()
        elif self.path == "/test":
            self.serve_test()
        elif self.path == "/api/state-stream":
            self.state_stream()
        elif self.path == "/api/state-snapshot":
            with STATE_LOCK:
                snapshot = list(STATE_SNAPSHOT.values())
            self.send_json_response(snapshot)
        elif self.path.startswith("/video/"):
            self.serve_video()
        elif self.path.startswith("/thumbnail/"):
            self.serve_thumbnail()
        elif self.path == "/api/videos":
            self.list_videos()
        elif self.path == '/api/captures':
            self.send_json_response({'captures': list_captures(get_instagram_clip_dir())})
        elif self.path == "/api/playlists":
            self.list_playlists()
        elif self.path == "/api/cookie-status":
            self.get_cookie_status()
        elif self.path == "/api/config":
            self.get_config()
        elif self.path.startswith("/api/metadata/"):
            self.get_metadata()
        elif self.path.startswith("/api/browse"):
            self.browse_dirs()
        elif self.path.startswith("/api/playlist/"):
            self.get_playlist()
        elif self.path.startswith("/api/video-cues/"):
            self.video_cues(False)
        elif self.path.startswith("/api/video-presets/"):
            self.get_video_presets()
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path == '/api/colour-palettes':
            try:
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 500_000:
                    raise ValueError('Invalid palette library size')
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError('Invalid palette library')
                self.send_json_response(COLOUR_PALETTES.save(payload))
            except LibraryConflict as error:
                self.send_catalog_error(409, str(error))
            except (ValueError, TypeError) as error:
                self.send_catalog_error(400, str(error))
            except OSError:
                self.send_catalog_error(500, 'Could not save colour palettes')
        elif self.path == '/api/library/import-capture':
            try:
                data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                if not isinstance(data, dict):
                    raise ValueError('Choose a saved capture')
                result = import_capture(get_instagram_clip_dir(), get_download_dir(), data.get('filename'))
                self.send_json_response({'ok': True, **result})
            except FileNotFoundError as error:
                self.send_catalog_error(404, str(error))
            except FileExistsError as error:
                self.send_catalog_error(409, str(error))
            except (ValueError, TypeError) as error:
                self.send_catalog_error(400, str(error))
            except OSError:
                self.send_catalog_error(500, 'Could not copy the capture to the library')
        elif self.path == '/api/library-catalog/manage':
            try:
                data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                if not isinstance(data, dict):
                    raise ValueError('Invalid tag change')
                result = LIBRARY_CATALOG.manage(data, {path.name for path in source_video_files()})
                self.send_json_response({'ok': True, **result})
            except CatalogConflict as error:
                self.send_catalog_error(409, str(error))
            except (ValueError, TypeError) as error:
                self.send_catalog_error(400, str(error))
        elif self.path == '/api/library-catalog':
            try:
                data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                if not isinstance(data, dict):
                    raise ValueError('Invalid video tags')
                filename = data.get('filename')
                if not isinstance(filename, str) or filename not in {path.name for path in source_video_files()}:
                    raise ValueError('Choose a video in the library')
                entry = LIBRARY_CATALOG.update(filename, {**data, 'source': 'manual'}, data.get('expectedRevision'))
                self.send_json_response({'ok': True, 'catalog': entry})
            except CatalogConflict as error:
                self.send_catalog_error(409, str(error))
            except (ValueError, TypeError) as error:
                self.send_error(400, str(error))
        elif self.path == '/api/control-session':
            self.control_session()
        elif self.path == '/api/output-window':
            try:
                data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                if data.get('operation') == 'open':
                    self.send_json_response({'ok': True, **MAC_OUTPUT.open()})
                    return
                if not self.allow_playout_control(data):
                    return
                if not isinstance(data.get('enabled'), bool):
                    raise ValueError('enabled must be true or false')
                self.send_json_response({'ok': True, **MAC_OUTPUT.set_fullscreen(data['enabled'])})
            except Exception as error:
                self.send_response(503)
                body = json.dumps({'ok': False, 'error': str(error)}).encode()
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        elif self.path == "/api/remote-status":
            self.update_remote_status()
        elif self.path == "/api/remote-command":
            self.remote_command()
        elif self.path == "/api/state":
            self.update_state()
        elif self.path == "/api/refresh-cookies":
            self.handle_refresh_cookies()
        elif self.path == "/download":
            self.handle_download()
        elif self.path == "/api/config":
            self.update_config()
        elif self.path == "/api/library-order":
            self.save_library_order()
        elif self.path == '/api/library/reveal':
            self.reveal_library_video()
        elif self.path == "/api/convert":
            self.handle_convert()
        elif self.path.startswith("/api/playlist/"):
            self.save_playlist()
        elif self.path.startswith("/api/video-cues/"):
            self.video_cues(True)
        elif self.path.startswith("/api/video-presets/"):
            self.save_video_presets()
        else:
            self.send_error(404)

    def do_DELETE(self):
        if self.path.startswith("/api/video/"):
            self.delete_video()
        elif self.path.startswith("/api/playlist/"):
            self.delete_playlist()
        else:
            self.send_error(404)

    def serve_html(self):
        content = HTML_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_output(self):
        if not OUTPUT_FILE.exists():
            self.send_error(404, "output.html not found")
            return
        content = OUTPUT_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_transition_engine(self):
        content = (BASE_DIR / "transition_engine.js").read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "application/javascript; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_javascript(self, filename):
        content = (BASE_DIR / filename).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "application/javascript; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_effects(self):
        if not EFFECTS_FILE.exists():
            self.send_error(404, "effects.html not found")
            return
        content = EFFECTS_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_vfx_controller(self):
        if not VFX_CONTROLLER_FILE.exists():
            self.send_error(404, "vfx.html not found")
            return
        content = VFX_CONTROLLER_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_vfx_engine(self):
        if not VFX_ENGINE_FILE.exists():
            self.send_error(404, "vfx_engine.js not found")
            return
        content = VFX_ENGINE_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_version1_logo(self):
        if not VERSION1_LOGO_FILE.exists():
            self.send_error(404, "Version1 logo not found")
            return
        content = VERSION1_LOGO_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", len(content))
        self.end_headers()
        self.wfile.write(content)

    def serve_version1_hero(self):
        if not VERSION1_HERO_FILE.exists():
            self.send_error(404, "Version1 3D source not found")
            return
        content = VERSION1_HERO_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "image/svg+xml")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_version1_bungee(self):
        if not VERSION1_BUNGEE_FILE.exists():
            self.send_error(404, "Version1 font not found")
            return
        content = VERSION1_BUNGEE_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "font/ttf")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def serve_test(self):
        if not TEST_FILE.exists():
            self.send_error(404, "test_layouts.html not found")
            return
        content = TEST_FILE.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", len(content))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def state_stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        with STATE_LOCK:
            STATE_CLIENTS.append(self.wfile)
        try:
            while True:
                time.sleep(1)
                self.wfile.write(b": keepalive\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with STATE_LOCK:
                if self.wfile in STATE_CLIENTS:
                    STATE_CLIENTS.remove(self.wfile)

    def send_catalog_error(self, status, message):
        body = json.dumps({'error': message}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def control_session(self):
        data = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
        action, identity = data.get('action'), data.get('id')
        if action not in ('heartbeat', 'claim', 'release') or (action != 'release' and (not isinstance(identity, str) or not 1 <= len(identity) <= 150)):
            self.send_error(400, 'Invalid control session')
            return
        with STATE_LOCK:
            state = control_status()
            if action == 'release':
                if state['owner']:
                    CONTROL_SESSION['revoked'].add(state['owner'])
                CONTROL_SESSION['owner'] = None
            elif state['owner'] in (None, identity):
                if action == 'claim':
                    CONTROL_SESSION['revoked'].discard(identity)
                if identity not in CONTROL_SESSION['revoked']:
                    CONTROL_SESSION.update(owner=identity, seen=time.time())
            state = {**control_status(), 'allowed': CONTROL_SESSION['owner'] == identity}
        self.send_json_response(state)

    def allow_playout_control(self, data):
        with STATE_LOCK:
            owner = control_status()['owner']
            identity = data.get('controllerId')
            allowed = identity == owner if owner else not identity
        if not allowed:
            body = json.dumps({'error': 'The iPad has control.' if owner else 'Control has returned to the Mac. Tap Take remote control on the iPad to reconnect.'}).encode()
            self.send_response(423)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        return allowed

    def update_remote_status(self):
        data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        role = data.get("role")
        if role not in ("host", "output"):
            self.send_error(400, "Invalid remote role")
            return
        with STATE_LOCK:
            previous = REMOTE_STATUS.get(role, {})
            if (role == "host" and time.time() - previous.get("seen", 0) < 6
                    and previous.get("id") != data.get("id")):
                self.send_error(409, "Another Mac engine is already connected")
                return
            REMOTE_STATUS[role] = {**data, "seen": time.time()}
        self.send_json_response({"ok": True})

    def remote_command(self):
        data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        if not self.allow_playout_control(data):
            return
        allowed = {"take", "playlist", "stop", "next", "auto", "hold", "lock", "nextBeat", "tap", "resync", "autoSettings"}
        if data.get("action") not in allowed or not isinstance(data.get("id"), str):
            self.send_error(400, "Invalid remote command")
            return
        with STATE_LOCK:
            host = REMOTE_STATUS.get("host", {})
            connected = time.time() - host.get("seen", 0) < 6
            host_id = host.get("id")
        if not connected:
            self.send_error(409, "Open the Mac output and wait for its engine to connect")
            return
        self.publish_state({**data, "type": "remoteCommand", "hostId": host_id})
        self.send_json_response({"ok": True})

    def update_state(self):
        length = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(length))
        if data.get('type') in ('setColourGrade', 'colourClock'):
            try:
                if data['type'] == 'setColourGrade':
                    data['grade'] = validate_grade(data.get('grade'))
                if 'clock' in data or data['type'] == 'colourClock':
                    data['clock'] = validate_clock(data.get('clock'))
            except (ValueError, TypeError) as error:
                self.send_catalog_error(400, str(error))
                return
        if data.get('type') == 'cameraMotionFrame':
            image = data.get('image')
            if (not isinstance(data.get('sourceId'), str) or not re.fullmatch(r'[A-Za-z0-9._:-]{1,100}', data['sourceId'])
                    or not isinstance(data.get('seq'), int) or data['seq'] < 0
                    or (image is not None and (not isinstance(image, str) or not image.startswith('data:image/png;base64,') or len(image) > 130000))):
                self.send_error(400, 'Invalid camera motion frame')
                return
        self.publish_state(data)
        self.send_json_response({"ok": True})

    def publish_state(self, data):
        msg = f"data: {json.dumps(data)}\n\n".encode()
        dead = []
        with STATE_LOCK:
            if data.get("type") not in ("vfxPulse", "remoteCommand", "outputFullscreen", "cameraMotionFrame"):
                if data.get("type") == "loadVideo":
                    STATE_SNAPSHOT.pop("seek", None)
                key = "transport" if data.get("type") in ("play", "pause") else data.get("type")
                STATE_SNAPSHOT.pop(key, None)
                STATE_SNAPSHOT[key] = data
            for client in STATE_CLIENTS:
                try:
                    client.write(msg)
                    client.flush()
                except Exception:
                    dead.append(client)
            for d in dead:
                STATE_CLIENTS.remove(d)

    def serve_video(self):
        filename = urllib.parse.unquote(self.path[len("/video/"):])
        safe_name = Path(filename).name
        filepath = resolve_video_path(safe_name)

        self.serve_media_file(filepath)

    def serve_media_file(self, filepath):
        if not filepath.is_file():
            self.send_error(404, "Video not found")
            return

        size = filepath.stat().st_size
        start, end = 0, size - 1
        byte_range = self.headers.get('Range')
        if byte_range:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', byte_range.strip())
            try:
                if not match or not any(match.groups()):
                    raise ValueError()
                first, last = match.groups()
                if first:
                    start = int(first)
                    end = min(int(last), size - 1) if last else size - 1
                else:
                    suffix = int(last)
                    if suffix <= 0:
                        raise ValueError()
                    start = max(0, size - suffix)
                if start > end or start >= size:
                    raise ValueError()
            except ValueError:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
        length = max(0, end - start + 1)
        self.send_response(206 if byte_range else 200)
        self.send_header("Content-Type", "video/webm" if str(filepath).lower().endswith('.webm') else "video/mp4")
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if byte_range:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()

        with open(filepath, "rb") as f:
            f.seek(start)
            try:
                while length:
                    chunk = f.read(min(65536, length))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    length -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def list_videos(self):
        catalogue = LIBRARY_CATALOG.read()
        dl = get_download_dir()
        with LIBRARY_ORDER_LOCK:
            saved_order = read_library_order()
        order_positions = {name: index for index, name in enumerate(saved_order)}
        files = source_video_files()
        files.sort(key=lambda f: order_positions.get(f.name, len(saved_order)))
        videos = []
        # Instagram exports are background assets, not source visuals.
        for f in files:
            stat = f.stat()
            entry = {
                "filename": f.name,
                "path": str(f.resolve()),
                "finder_available": sys.platform == 'darwin',
                "size": stat.st_size,
                "modified": stat.st_mtime,
                "catalog": catalogue.get(f.name, {}),
            }
            info_path = dl / (f.stem + ".info.json")
            if info_path.exists():
                try:
                    meta = json.loads(info_path.read_text())
                    entry["uploader"] = meta.get("channel", "")
                except Exception:
                    pass
            videos.append(entry)
        self.send_json_response(videos)

    def reveal_library_video(self):
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 8192:
                raise ValueError('Invalid video request')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError('Invalid video request')
            path = library_video_path(payload.get('filename'))
            if sys.platform != 'darwin':
                self.send_catalog_error(501, 'Open in Finder is available when the server runs on a Mac.')
                return
            subprocess.run(['/usr/bin/open', '-R', str(path)], check=True,
                           capture_output=True, timeout=5)
            self.send_json_response({'ok': True})
        except (ValueError, TypeError) as error:
            self.send_catalog_error(400, str(error))
        except FileNotFoundError as error:
            self.send_catalog_error(404, str(error))
        except (OSError, subprocess.SubprocessError):
            self.send_catalog_error(500, 'Could not reveal the video in Finder. Try again on the Mac.')

    def save_library_order(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length < 1 or length > 100_000:
                raise ValueError("Invalid library order")
            data = json.loads(self.rfile.read(length))
            order = data["order"]
            if (not isinstance(order, list)
                or not all(isinstance(name, str) for name in order)
                or len(order) != len(set(order))):
                raise ValueError("Invalid library order")
            with LIBRARY_ORDER_LOCK:
                files = source_video_files()
                existing = {f.name for f in files}
                if not set(order).issubset(existing):
                    raise ValueError("Unknown video in library order")
                # A download may finish while the browser is reordering.
                full_order = order + [f.name for f in files if f.name not in order]
                write_library_order(full_order)
        except (KeyError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid library order")
            return
        self.send_json_response({"ok": True, "order": full_order})

    def get_metadata(self):
        filename = urllib.parse.unquote(self.path[len("/api/metadata/"):])
        safe_name = Path(filename).name
        stem = Path(safe_name).stem
        info_path = get_download_dir() / f"{stem}.info.json"
        if not info_path.exists():
            self.send_json_response({})
            return
        try:
            raw = json.loads(info_path.read_text())
            self.send_json_response({
                "channel": raw.get("channel", ""),
                "uploader": raw.get("uploader", ""),
                "description": raw.get("description", ""),
                "webpage_url": raw.get("webpage_url", ""),
                "upload_date": raw.get("upload_date", ""),
                "duration": raw.get("duration"),
            })
        except Exception:
            self.send_json_response({})

    def serve_thumbnail(self):
        filename = urllib.parse.unquote(self.path[len("/thumbnail/"):])
        safe_name = Path(filename).name
        video_path = resolve_video_path(safe_name)

        if not video_path.exists():
            self.send_error(404, "Video not found")
            return

        THUMB_DIR.mkdir(exist_ok=True)
        thumb_name = video_path.stem + ".jpg"
        thumb_path = THUMB_DIR / thumb_name

        if not thumb_path.exists() or thumb_path.stat().st_size == 0:
            ffmpeg = find_working_ffmpeg()
            if not ffmpeg:
                self.send_error(500, "No working FFmpeg found for thumbnail generation")
                return
            try:
                result = subprocess.run([
                    ffmpeg, "-y", "-i", str(video_path),
                    "-vframes", "1", "-ss", "0.5",
                    "-vf", "scale=320:-1",
                    "-q:v", "4",
                    str(thumb_path),
                ], capture_output=True, timeout=10)
            except (OSError, subprocess.TimeoutExpired):
                self.send_error(500, "Thumbnail generation failed")
                return
            if result.returncode != 0:
                self.send_error(500, "Thumbnail generation failed")
                return

        if not thumb_path.exists() or thumb_path.stat().st_size == 0:
            self.send_error(500, "Thumbnail generation failed")
            return

        data = thumb_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", len(data))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.end_headers()
        self.wfile.write(data)

    def list_playlists(self):
        PLAYLIST_DIR.mkdir(exist_ok=True)
        playlists = []
        for f in sorted(PLAYLIST_DIR.glob("*.json")):
            try:
                data = json.loads(f.read_text())
                playlists.append({"slug": f.stem, "name": data.get("name", f.stem)})
            except Exception:
                pass
        self.send_json_response(playlists)

    def get_playlist(self):
        slug = urllib.parse.unquote(self.path[len("/api/playlist/"):])
        safe = Path(slug).name
        filepath = PLAYLIST_DIR / f"{safe}.json"
        if not filepath.exists():
            self.send_error(404, "Playlist not found")
            return
        self.send_json_response(json.loads(filepath.read_text()))

    def save_playlist(self):
        slug = urllib.parse.unquote(self.path[len("/api/playlist/"):])
        safe = Path(slug).name
        length = int(self.headers.get("Content-Length", 0))
        try:
            if not 0 < length <= 4_000_000:
                raise ValueError('Playlist must be under 4 MB')
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or not isinstance(data.get('entries'), list):
                raise ValueError('Invalid playlist')
            for entry in data['entries']:
                if not isinstance(entry, dict):
                    raise ValueError('Invalid playlist entry')
                duration = entry.get('duration', {})
                seconds = duration.get('value', 86400) if duration.get('type') == 'seconds' else 86400
                validate_entry_colours(entry, seconds)
        except (ValueError, TypeError) as error:
            self.send_catalog_error(400, str(error))
            return
        PLAYLIST_DIR.mkdir(exist_ok=True)
        (PLAYLIST_DIR / f"{safe}.json").write_text(json.dumps(data, indent=2))
        self.send_json_response({"ok": True})

    def video_cues(self, save):
        filename = urllib.parse.unquote(self.path[len('/api/video-cues/'):])
        if filename != Path(filename).name or not resolve_video_path(filename).is_file():
            self.send_error(404, 'Video not found')
            return
        try:
            if save:
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 100_000:
                    raise ValueError('Invalid cue data')
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError('Invalid cue data')
                result = VIDEO_CUES.save(filename, data)
            else:
                result = VIDEO_CUES.read(filename)
            self.send_json_response(result)
        except (ValueError, TypeError) as error:
            content = json.dumps({'error': str(error)}).encode()
            self.send_response(409 if isinstance(error, CueConflict) else 400)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', len(content))
            self.end_headers()
            self.wfile.write(content)

    def get_video_presets(self):
        filename = Path(urllib.parse.unquote(self.path[len("/api/video-presets/"):])).name
        path = video_preset_path(filename)
        if not path.exists():
            self.send_json_response({"video": filename, "presets": []})
            return
        self.send_json_response(json.loads(path.read_text()))

    def save_video_presets(self):
        filename = Path(urllib.parse.unquote(self.path[len("/api/video-presets/"):])).name
        if not resolve_video_path(filename).is_file():
            self.send_error(404, "Video not found")
            return
        length = int(self.headers.get("Content-Length", 0))
        if length < 1 or length > 2_000_000:
            self.send_error(400, "Invalid preset data")
            return
        try:
            data = json.loads(self.rfile.read(length))
            presets = data["presets"]
            if not isinstance(presets, list) or len(presets) > 100:
                raise ValueError("Invalid preset list")
            validated = []
            ids = set()
            for preset in presets:
                preset_id = str(preset["id"])
                name = str(preset["name"]).strip()
                view = preset["view"]
                panel = int(preset["preset"])
                loop_mode = int(preset["loopMode"])
                speed = float(preset.get("speed", 1))
                zoom = float(preset["zoom"])
                pan_x = float(preset["panX"])
                pan_y = float(preset["panY"])
                if (not preset_id or len(preset_id) > 80 or preset_id in ids
                    or not name or len(name) > 80
                    or view not in {"single", "dual", "triple", "quad", "octo", "six"}
                    or not 1 <= panel <= 32 or not 0 <= loop_mode <= 2
                    or not math.isfinite(speed) or not 0.25 <= speed <= 2
                    or speed * 4 != int(speed * 4)
                    or not math.isfinite(zoom) or not 0.25 <= zoom <= 4
                    or not math.isfinite(pan_x) or not -1 <= pan_x <= 1
                    or not math.isfinite(pan_y) or not -1 <= pan_y <= 1):
                    raise ValueError("Invalid preset")
                ids.add(preset_id)
                validated.append({"id": preset_id, "name": name, "view": view,
                                  "preset": panel, "loopMode": loop_mode,
                                  "speed": speed, "zoom": zoom, "panX": pan_x, "panY": pan_y})
                if preset.get('sourceRange') is not None:
                    validated[-1]['sourceRange'] = validate_range(preset['sourceRange'])
                if preset.get('colourGrade') is not None:
                    validated[-1]['colourGrade'] = validate_grade(preset['colourGrade'])
        except (KeyError, TypeError, ValueError, json.JSONDecodeError):
            self.send_error(400, "Invalid preset data")
            return
        VIDEO_PRESET_DIR.mkdir(exist_ok=True)
        video_preset_path(filename).write_text(json.dumps({"video": filename, "presets": validated}, indent=2))
        self.send_json_response({"ok": True, "presets": validated})

    def delete_video(self):
        filename = urllib.parse.unquote(self.path[len("/api/video/"):])
        safe_name = Path(filename).name
        video_path = resolve_video_path(safe_name)
        if not video_path.exists():
            self.send_error(404, "Video not found")
            return
        video_path.unlink()
        with LIBRARY_ORDER_LOCK:
            order = read_library_order()
            if safe_name in order:
                write_library_order([name for name in order if name != safe_name])
        preset_path = video_preset_path(safe_name)
        if preset_path.exists():
            preset_path.unlink()
        info_path = video_path.parent / (video_path.stem + ".info.json")
        if info_path.exists():
            info_path.unlink()
        thumb_path = THUMB_DIR / (video_path.stem + ".jpg")
        if thumb_path.exists():
            thumb_path.unlink()
        self.send_json_response({"ok": True})

    def delete_playlist(self):
        slug = urllib.parse.unquote(self.path[len("/api/playlist/"):])
        safe = Path(slug).name
        filepath = PLAYLIST_DIR / f"{safe}.json"
        if filepath.exists():
            filepath.unlink()
        self.send_json_response({"ok": True})

    def browse_dirs(self):
        query = urllib.parse.urlparse(self.path).query
        params = urllib.parse.parse_qs(query)
        raw = params.get("path", [str(Path.home())])[0]
        target = Path(raw).expanduser().resolve()
        if not target.is_dir():
            target = Path.home()
        dirs = []
        try:
            for entry in sorted(target.iterdir(), key=lambda e: e.name.lower()):
                if entry.name.startswith("."):
                    continue
                if entry.is_dir():
                    dirs.append(entry.name)
        except PermissionError:
            pass
        parent = str(target.parent) if target != target.parent else None
        self.send_json_response({
            "current": str(target),
            "parent": parent,
            "dirs": dirs,
        })

    def get_cookie_status(self):
        self.send_json_response(cookie_status())

    def handle_refresh_cookies(self):
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length)) if length else {}
        password = body.get("password")
        config = load_config()
        browser = body.get('browser', config.get('instagram_cookie_browser', 'chrome'))
        profile = body.get('profile', config.get('instagram_cookie_profile', ''))
        if isinstance(profile, str):
            profile = profile.strip()
        try:
            instagram_auth.validate_source(browser, profile)
        except ValueError as error:
            self.send_json_response({'ok':False, 'error':str(error)})
            return
        config.update(instagram_cookie_browser=browser, instagram_cookie_profile=profile)
        save_config(config)
        ok = refresh_cookies(password=password, browser=browser, profile=profile)
        result = cookie_status()
        result.update(ok=ok, error=LAST_COOKIE_ERROR)
        self.send_json_response(result)

    def get_config(self):
        self.send_json_response(load_config())

    def update_config(self):
        length = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(length))
        config = load_config()
        if "download_dir" in data:
            raw = data["download_dir"].strip()
            if not raw:
                self.send_json_response({"ok": False, "error": "Path cannot be empty"})
                return
            config["download_dir"] = raw
        if "instagram_clip_dir" in data:
            raw = data["instagram_clip_dir"]
            if not isinstance(raw, str):
                self.send_json_response({"ok": False, "error": "Clip folder must be a path"})
                return
            raw = raw.strip()
            if raw:
                folder = Path(raw).expanduser()
                if not folder.is_absolute():
                    folder = BASE_DIR / folder
                try:
                    folder.mkdir(parents=True, exist_ok=True)
                except OSError as error:
                    self.send_json_response({"ok": False, "error": f"Cannot use clip folder: {error}"})
                    return
            config["instagram_clip_dir"] = raw
        save_config(config)
        dl = get_download_dir()
        dl.mkdir(parents=True, exist_ok=True)
        clip_dir = get_instagram_clip_dir()
        clip_dir.mkdir(parents=True, exist_ok=True)
        selected = clip_dir if "instagram_clip_dir" in data else dl
        self.send_json_response({"ok": True, "resolved": str(selected)})

    def handle_download(self):
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length))
        url = body.get("url", "").strip()

        if not url or "instagram.com" not in url:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            self.send_sse({"status": "error", "message": "Invalid Instagram URL."})
            return

        dl = get_download_dir()
        dl.mkdir(parents=True, exist_ok=True)

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()

        cookie_args = get_cookie_args()
        if not cookie_args:
            self.send_sse({"status": "need_cookies",
                           "message": "Instagram cookies expired. Refresh them in the connection panel."})
            return

        self.send_sse({"status": "progress", "message": "Starting yt-dlp..."})
        result = self._run_ytdlp(url, dl, cookie_args)

        if result == "auth_fail":
            self.send_sse({"status": "progress", "message": "Session expired, refreshing cookies..."})
            refresh_cookies()
            cookie_args = get_cookie_args()
            if cookie_args:
                result = self._run_ytdlp(url, dl, cookie_args)

        if result == "auth_fail":
            self.send_sse({"status": "need_cookies",
                           "message": "Instagram login required. Refresh cookies in the connection panel."})
        elif isinstance(result, str) and result.startswith("error:"):
            self.send_sse({"status": "error", "message": result[6:]})
        elif result:
            self.send_sse({"status": "done", "filename": result})
        else:
            self.send_sse({"status": "error", "message": "Download completed but no file found."})

    def _run_ytdlp(self, url, dl, cookie_args):
        cmd = [
            "yt-dlp",
            "--no-warnings",
            "--newline",
            *cookie_args,
            "-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
            "--merge-output-format", "mp4",
            "--write-info-json",
            "-o", str(dl / "%(title).80s_%(id)s.%(ext)s"),
            "--print", "after_move:filename",
            url,
        ]

        try:
            proc = subprocess.Popen(
                cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
            )

            final_filename = None
            output_lines = []
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                output_lines.append(line)

                if line.startswith("[download]") and "%" in line:
                    match = re.search(r"(\d+\.?\d*)%", line)
                    if match:
                        self.send_sse({"status": "progress", "message": f"Downloading... {match.group(1)}%"})
                elif line.startswith("[Merger]"):
                    self.send_sse({"status": "progress", "message": "Merging audio and video..."})
                elif line.startswith(str(dl)):
                    final_filename = Path(line).name

            proc.wait()

            full_output = "\n".join(output_lines).lower()
            if proc.returncode != 0 and ("login" in full_output or "cookie" in full_output
                                          or "unauthorized" in full_output or "403" in full_output):
                return "auth_fail"

            if proc.returncode == 0 and final_filename:
                return final_filename
            elif proc.returncode == 0:
                files = sorted(dl.glob("*.mp4"), key=os.path.getmtime, reverse=True)
                if files:
                    return files[0].name
                return None
            else:
                return "error:Download failed. Check the URL and try again."

        except FileNotFoundError:
            return "error:yt-dlp not found. Install it with: brew install yt-dlp"
        except Exception as e:
            return f"error:{e}"

    def handle_convert(self):
        length = int(self.headers.get("Content-Length", 0))
        if length == 0:
            self.send_json_response({"ok": False, "error": "Empty recording received"})
            return

        profile = self.headers.get("X-Recording-Profile", "")
        social_capture = profile in {
            "instagram_4x5", "instagram_9x16", "instagram_1x1",
            "facebook_4x5", "facebook_16x9", "facebook_9x16", "facebook_1x1",
        }
        reusable_render = profile in {'logo_render_9x16', 'logo_render_16x9', 'logo_render_1x1', 'photo_render_9x16', 'photo_render_16x9', 'photo_render_1x1'}
        clip_capture = social_capture or reusable_render
        dl = get_instagram_clip_dir() if social_capture else get_download_dir()
        dl.mkdir(parents=True, exist_ok=True)
        prefix = profile if clip_capture else "recording"
        timestamp = time.strftime("%Y%m%d_%H%M%S")
        if clip_capture:
            timestamp += f"_{time.time_ns() % 1_000_000_000:09d}"
        webm_path = dl / f"{prefix}_{timestamp}.webm"
        mp4_path = dl / f"{prefix}_{timestamp}.mp4"

        duration = None
        conversion_args = None
        if clip_capture:
            try:
                duration = float(self.headers.get("X-Recording-Duration", ""))
                if not 0.1 <= duration <= 600 or not math.isfinite(duration):
                    raise ValueError("Invalid clip length")
                conversion_args = instagram_conversion_args(
                    webm_path, duration, self.headers.get("X-Loop-Transition", "none"),
                    float(self.headers.get("X-Loop-Transition-Duration", "0")))
            except ValueError as error:
                self.send_json_response({"ok": False, "error": str(error)})
                return

        body = self.rfile.read(length)
        if len(body) == 0:
            self.send_json_response({"ok": False, "error": "No data received"})
            return

        webm_path.write_bytes(body)

        try:
            ffmpeg = find_working_ffmpeg()
            if not ffmpeg:
                raise RuntimeError("No working FFmpeg found for recording conversion")
            command = [ffmpeg, "-y"]
            command += conversion_args if clip_capture else ["-i", str(webm_path)]
            command += ["-c:v", "libx264", "-preset", "fast", "-crf", "18" if reusable_render else "23", "-pix_fmt", "yuv420p"]
            if clip_capture:
                command += ["-an", "-movflags", "+faststart"]
            else:
                command += ["-c:a", "aac", "-b:a", "128k"]
            command.append(str(mp4_path))
            result = subprocess.run(command, capture_output=True, timeout=600)

            webm_path.unlink(missing_ok=True)

            if result.returncode == 0 and mp4_path.exists():
                self.send_json_response({"ok": True, "filename": mp4_path.name, "folder": str(dl)})
            else:
                err = result.stderr.decode()[-200:] if result.stderr else "unknown"
                self.send_json_response({"ok": False, "error": f"ffmpeg failed: {err}"})
        except Exception as e:
            webm_path.unlink(missing_ok=True)
            self.send_json_response({"ok": False, "error": str(e)})

    def send_sse(self, data):
        msg = f"data: {json.dumps(data)}\n\n"
        self.wfile.write(msg.encode())
        self.wfile.flush()

    def send_json_response(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(body))
        self.end_headers()
        self.wfile.write(body)


class Handler(PhotoRoutesMixin, CutoutRoutesMixin, EditorRoutesMixin, BaseHandler):
    """Complete application, including the default editor and Show Builder."""

    def get_cutouts(self):
        return CUTOUTS

    def get_photos(self):
        return PHOTOS

    def get_cutout_library(self):
        return get_download_dir()


def main(handler=Handler):
    global MAC_OUTPUT
    parser = argparse.ArgumentParser(description='Club Visuals application server')
    parser.add_argument('--port', type=int, default=PORT)
    parser.add_argument('--bind', default='0.0.0.0')
    args = parser.parse_args()
    MAC_OUTPUT = MacOutput(BASE_DIR, args.port)
    if not CONFIG_FILE.exists():
        save_config({'download_dir': './downloads'})
    get_download_dir().mkdir(parents=True, exist_ok=True)
    for directory in (THUMB_DIR, PLAYLIST_DIR, VIDEO_PRESET_DIR):
        directory.mkdir(exist_ok=True)
    try:
        httpd = ThreadedHTTPServer((args.bind, args.port), handler)
    except OSError as error:
        parser.exit(1, f'Cannot listen on {args.port}: {error}\nStop the existing server before launching this one.\n')
    print(f'Club Visuals: http://localhost:{args.port}/', flush=True)
    print(f'Classic UI:   http://localhost:{args.port}/classic', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
