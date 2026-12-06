# Photos workspace

Open **Photos** in the main navigation. Photo selections, object authoring,
scene composition, playback and recording live in this workspace. Video and VFX
keep their own state and transport.

## Original photos and selections

**Import Graff from Photos** exports rendered copies of the Graff album from the
server Mac. Apple Photos and its originals stay intact. Subsequent imports reuse
identical copies. JPEG, PNG and WebP uploads are also supported; use the Photos
import for HEIC images so Photos supplies rendered JPEG copies.

Select an original photo and drag a rectangle around the artwork. Drag inside
the selection to move it, or use the corner handles and percentage fields to
resize it. Freeform, square, landscape and portrait selections are available.

Give the detail a name and press **Save new selection**. This stores its name,
coordinates and original-photo reference in that photo's metadata. It creates
no cropped photo file. Several named selections can belong to the same photo.
Open any selection again to see its rectangle on the original, then adjust it
and save another named detail. Whole photo is the initial selection.

Selection previews and textures are rendered from the original in memory when
needed. Earlier selection IDs and scene references remain compatible, including
selections created before coordinate-only storage. The metadata uses
`selections`; older `crops` records are read as selections. Existing photo copies,
selection IDs, coordinates and names are retained.

## Objects and scenes

In **Selections & single object**, choose surface wrap or chrome reflection,
then preview a sphere, cube, donut, cylinder, capsule, Version1 logo or 3D text. Adjust repeat,
roughness, depth and rotation. The authoring preview stays separate from playback
until you press a Photos playback button.

**Bouncing photo scene** supports up to 24 mixed cubes, spheres, donuts,
cylinders and capsules. Add the selected detail with the shape buttons or shape
selector, or use **Add 6 different photos**
for a quick collection. Each object has an independent selection, shape, size,
treatment, starting speed and spin. The photo selector shows thumbnails of the
saved selections alongside their names, with search and keyboard navigation.
Duplicate and remove objects as needed.

Objects bounce against the frame edges. With object collisions enabled, spheres
use circular collisions and cubes use the outlines of their projected rotating
faces. Donuts, cylinders and capsules use their projected exterior outlines;
the donut hole does not allow another object to pass through. A fixed simulation step and repeatable clock keep paused frames and
seeks consistent. Crowded collections are scaled together to fit the frame,
preserving relative sizes; the preview reports this scale.

Name the composition and **Save scene**, or **Save a copy** to retain an earlier
version. Load saved scenes from the selector. Definitions are stored in
`photos/scenes.json` and refer to selections on the original photos.

## Playback and video mixing

The Photos playback bar controls both single-object looks and scenes:

- **Play on its own** plays Photos on black, including when no video is loaded.
- **Mix over video** adds Photos as a transparent layer over the current video
  composition. Choose a video in Library or Prepare first.
- **Mix opacity** adjusts only the Photos layer.
- **Pause Photos**, **Restart** and **Stop Photos** control its own clock. Video
  playback and VFX remain independent.

The playback preview shows the actual Photos composition. **Fullscreen Photos**
enlarges it. Editing an object or selection does not replace a playing scene
until you press a playback button again. Playback remains private until you use
**Send to Mac**. Photos-only scenes can be sent without a video loaded; clean
output receives their independent layer and clock.

**Playlists → Add current view**, then save, includes the Photos layer alongside
that view's video/VFX settings. Playlist playback and seeking restore the layer
and its timing. Older playlists remain supported.

## Recording

Use **Record Photos MP4** in Photos playback. Choose the frame and duration;
recordings can contain Photos alone or the Photos/video mix. They are saved to
the source video library, with a download link in Photos. Recording Photos does
not require the VFX controller or the logo capture controls.

Photo copies and metadata live in the ignored `photos/` folder. Keep that folder
with playlist/model files when moving the show to another Mac.

The server needs Pillow for import and rendering selection previews:

```sh
python3 -m pip install -r requirements-photos.txt
```

Developer checks use isolated data and disposable Google Chrome:

```sh
python3 -m unittest test_photo_library test_remote_control -q
node --test test_photo_material.cjs test_photo_scene.cjs
python3 ui-redesign/check_photos_workspace.py
```
