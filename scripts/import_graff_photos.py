"""Import rendered copies of the named Graff album; never change Apple Photos."""
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from photo_library import PhotoLibrary

store = PhotoLibrary(ROOT / 'photos')
store.start_import()
last = ''
while True:
    with store.lock:
        status = dict(store.import_job)
    if status['message'] != last:
        print(status['message'], flush=True)
        last = status['message']
    if status['state'] != 'running':
        raise SystemExit(0 if status['state'] == 'complete' else 1)
    time.sleep(1)
