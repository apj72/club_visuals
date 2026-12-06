"""Private cutout authoring routes, separate from playout commands."""
import json
from pathlib import Path
import urllib.parse
from cutout_assets import CutoutConflict

ROOT = Path(__file__).resolve().parent


class CutoutRoutesMixin:
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == '/cutouts':
            return self.send_asset((ROOT / 'cutouts.html').read_bytes(), 'text/html; charset=utf-8')
        if url.path in ('/cutout_editor.js', '/cutout_editor.css', '/cutout_settings.js'):
            return self.send_asset((ROOT / url.path[1:]).read_bytes(), 'text/css' if url.path.endswith('.css') else 'text/javascript')
        if url.path == '/api/cutout-overlays':
            try:
                return self.send_json_response(self.get_cutouts().overlays())
            except (OSError, ValueError):
                return self.send_show_error(500, 'Could not list prepared cutout overlays')
        if not url.path.startswith(('/api/cutouts', '/cutout-asset/', '/cutout-mask/', '/cutout-outline/')):
            return super().do_GET()
        try:
            store = self.get_cutouts()
            parts = url.path.strip('/').split('/')
            if url.path == '/api/cutouts':
                return self.send_json_response(store.list())
            if url.path == '/api/cutouts/probe':
                return self.send_json_response(store.probe(urllib.parse.parse_qs(url.query).get('filename', [''])[0]))
            if len(parts) == 3 and parts[:2] == ['api', 'cutouts']:
                return self.send_json_response(store.read(parts[2]))
            if len(parts) == 4 and parts[:2] == ['api', 'cutouts'] and parts[3] == 'status':
                store.read(parts[2])
                return self.send_json_response(store.status(parts[2]))
            if len(parts)==4 and parts[:2]==['api','cutouts'] and parts[3]=='tracking-status':
                store.read(parts[2]);return self.send_json_response(store.track_status(parts[2]))
            if len(parts)==4 and parts[:2]==['api','cutouts'] and parts[3]=='tracking-info':
                store.read(parts[2]);root=store.folder(parts[2])/'tracking';prompts=json.loads((root/'prompts.json').read_text()) if (root/'prompts.json').is_file() else {'prompts':[],'anchor':0}
                return self.send_json_response({**prompts,'status':store.track_status(parts[2])})
            if len(parts) == 4 and parts[0] == 'cutout-asset':
                path = store.asset(parts[1], parts[2], parts[3])
                if path.suffix == '.png':
                    return self.send_asset(path.read_bytes(), 'image/png')
                return self.serve_media_file(path)
            if len(parts)==3 and parts[0]=='cutout-mask':
                frame=parts[2].removesuffix('.png')
                path=store.tracked_mask(parts[1],int(frame));return self.send_asset(path.read_bytes(),'image/png')
            if len(parts)==3 and parts[0]=='cutout-outline':
                frame=parts[2].removesuffix('.png')
                path=store.tracked_outline(parts[1],int(frame));return self.send_asset(path.read_bytes(),'image/png')
            self.send_error(404)
        except FileNotFoundError as error:
            self.send_show_error(404, str(error))
        except (ValueError, TypeError) as error:
            self.send_show_error(400, str(error))
        except (OSError, TimeoutError):
            self.send_show_error(500, 'Could not read the cutout project or video')

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if not path.startswith('/api/cutouts'):
            return super().do_POST()
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 200_000:
                raise ValueError('Cutout settings must be under 200 KB')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError('Invalid cutout settings')
            store = self.get_cutouts()
            if path == '/api/cutouts':
                return self.send_json_response(store.save(payload))
            parts = path.strip('/').split('/')
            if len(parts) != 4 or parts[:2] != ['api', 'cutouts']:
                return self.send_error(404)
            ident, operation = parts[2:]
            if operation == 'rename':
                return self.send_json_response(store.rename(ident, payload.get('name')))
            if operation == 'delete':
                return self.send_json_response(store.delete(ident))
            if operation == 'prepare':
                return self.send_json_response(store.prepare(ident, payload.get('revision')))
            if operation == 'track':
                return self.send_json_response(store.track(ident,payload))
            if operation == 'track-prompts':
                store.read(ident)
                _,_,clean=store.save_tracking_prompts(ident,payload)
                return self.send_json_response({'status':store.track_status(ident),'prompts':clean})
            if operation == 'cancel':
                store.read(ident)
                return self.send_json_response(store.cancel(ident))
            if operation == 'import':
                return self.send_json_response(store.import_mix(ident, payload.get('renderId'), self.get_cutout_library()))
            self.send_error(404)
        except CutoutConflict as error:
            self.send_show_error(409, str(error))
        except FileNotFoundError as error:
            self.send_show_error(404, str(error))
        except (ValueError, TypeError) as error:
            self.send_show_error(400, str(error))
        except OSError:
            self.send_show_error(500, 'Could not save or prepare the cutout')
