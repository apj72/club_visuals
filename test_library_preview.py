"""Validate library paths and Finder dispatch without opening native windows."""
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from unittest.mock import patch

import server


class LibraryPreviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.filename = "clip & ' <b> #%.mp4"
        (self.root / self.filename).write_bytes(b'video')
        self.patches = [patch.object(server, 'get_download_dir', return_value=self.root),
                        patch.object(server, 'LIBRARY_ORDER_FILE', self.root / 'order.json'),
                        patch.object(server, 'LIBRARY_CATALOG', server.LibraryCatalog(self.root / 'catalog.json')),
                        patch.object(server.sys, 'platform', 'darwin'),
                        patch.object(server.subprocess, 'run')]
        for item in self.patches:
            item.start()
        self.native = server.subprocess.run
        self.httpd = server.ThreadedHTTPServer(('127.0.0.1', 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.origin = f'http://127.0.0.1:{self.httpd.server_port}'

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        for item in reversed(self.patches):
            item.stop()
        self.temp.cleanup()

    def request(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        request = urllib.request.Request(self.origin + path, data=data,
                                         headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=5) as response:
            return json.load(response)

    def test_paths_and_popup_metadata_preserve_special_characters(self):
        entry, = self.request('/api/videos')
        self.assertEqual(entry['path'], str((self.root / self.filename).resolve()))
        info = self.request('/api/library/video?filename=' + urllib.parse.quote(self.filename, safe=''))
        self.assertEqual(info, {'filename': self.filename, 'path': entry['path'], 'finder_available': True})
        for route, marker in (('/library-preview?filename=clip.mp4', b'libraryPreviewVideo'),
                              ('/library_preview.js', b'window.LibraryPreview')):
            with urllib.request.urlopen(self.origin + route) as response:
                self.assertIn(marker, response.read())

    def test_finder_selects_exact_library_file_without_a_shell(self):
        self.assertTrue(self.request('/api/library/reveal', {'filename': self.filename})['ok'])
        self.native.assert_called_once_with(['/usr/bin/open', '-R', str((self.root / self.filename).resolve())],
                                            check=True, capture_output=True, timeout=5)

    def test_rejects_arbitrary_paths_missing_files_and_non_source_media(self):
        (self.root / 'instagram_export.mp4').write_bytes(b'capture')
        for filename, code in (('../outside.mp4', 400), (str(self.root / self.filename), 400),
                               ('bad\\file.mp4', 400), ('instagram_export.mp4', 400),
                               ('missing.mp4', 404), ('clip.txt', 400), (None, 400)):
            with self.subTest(filename=filename):
                for route, payload in (('/api/library/reveal', {'filename': filename}),
                                       ('/api/library/video?filename=' + urllib.parse.quote(filename or ''), None)):
                    with self.assertRaises(urllib.error.HTTPError) as caught:
                        self.request(route, payload)
                    self.assertEqual(caught.exception.code, code)
        self.native.assert_not_called()

    def test_reports_finder_failure_and_non_mac_server(self):
        self.native.side_effect = subprocess.CalledProcessError(1, 'open')
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.request('/api/library/reveal', {'filename': self.filename})
        self.assertEqual(caught.exception.code, 500)
        self.native.reset_mock()
        with patch.object(server.sys, 'platform', 'linux'):
            self.assertFalse(self.request('/api/videos')[0]['finder_available'])
            with self.assertRaises(urllib.error.HTTPError) as caught:
                self.request('/api/library/reveal', {'filename': self.filename})
            self.assertEqual(caught.exception.code, 501)
        self.native.assert_not_called()


if __name__ == '__main__':
    unittest.main()
