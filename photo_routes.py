"""Photo studio routes; originals in Apple Photos are never modified."""
import json
from pathlib import Path
import urllib.parse
from photo_library import MAX_UPLOAD, PhotoSceneConflict

ROOT = Path(__file__).resolve().parent


class PhotoRoutesMixin:
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == '/photos':
            return self.send_asset((ROOT / 'photos.html').read_bytes(), 'text/html; charset=utf-8')
        if url.path in ('/photo_studio.js', '/photo_studio.css', '/photo_scene.js', '/photo_scene_editor.js', '/photo_layer.js', '/photo_playback.js', '/photo_controls.js', '/photo_picker.js'):
            return self.send_asset((ROOT / url.path[1:]).read_bytes(), 'text/css' if url.path.endswith('.css') else 'text/javascript')
        if url.path not in ('/api/photos','/api/photo-scenes') and not url.path.startswith(('/photo-asset/','/photo-selection-thumb/')):
            return super().do_GET()
        try:
            store = self.get_photos()
            if url.path == '/api/photo-scenes':
                return self.send_json_response(store.scenes())
            if url.path == '/api/photos':
                return self.send_json_response(store.list())
            parts = url.path.strip('/').split('/')
            if len(parts) == 3:
                return self.send_asset(store.asset_bytes(parts[1], parts[2],160 if parts[0]=='photo-selection-thumb' else 2048), 'image/jpeg')
            return self.send_error(404)
        except FileNotFoundError as error:
            return self.send_show_error(404, str(error))
        except (ValueError, TypeError) as error:
            return self.send_show_error(400, str(error))
        except ImportError:
            return self.send_show_error(503, 'Photo selection previews need Pillow on the server.')
        except OSError:
            return self.send_show_error(500, 'Could not read the photo library')

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path != '/api/photo-scenes' and not path.startswith('/api/photos/'):
            return super().do_POST()
        try:
            length = int(self.headers.get('Content-Length', 0))
            if path == '/api/photos/upload':
                if not 0 < length <= MAX_UPLOAD:
                    raise ValueError('Choose a photo smaller than 50 MB')
                name = urllib.parse.unquote(self.headers.get('X-Photo-Name', 'Photo'))
                return self.send_json_response(self.get_photos().ingest(self.rfile.read(length), name))
            if not 0 < length <= (65536 if path == '/api/photo-scenes' else 8192):
                raise ValueError('Invalid photo settings')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError('Invalid photo settings')
            if path == '/api/photo-scenes':
                return self.send_json_response(self.get_photos().save_scene(payload))
            if path == '/api/photos/import-graff':
                return self.send_json_response(self.get_photos().start_import())
            parts = path.strip('/').split('/')
            if len(parts) == 4 and parts[3] in ('crops','selections'):
                return self.send_json_response(self.get_photos().save_crop(parts[2], payload))
            return self.send_error(404)
        except PhotoSceneConflict as error:
            return self.send_show_error(409, str(error))
        except FileNotFoundError as error:
            return self.send_show_error(404, str(error))
        except (ValueError, TypeError) as error:
            return self.send_show_error(400, str(error))
        except ImportError:
            return self.send_show_error(503, 'Photo import needs Pillow. Install the photo requirements on the Mac.')
        except OSError:
            return self.send_show_error(500, 'Could not save the photo or crop')
