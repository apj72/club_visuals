# Cutout Studio: transparent subject overlays

First stage implemented 23 November 2026. Open **Library → Prepare cutout** or
visit `/cutouts` on the running application.

Cutout Studio prepares a transparent foreground asset from a video. Use SAM 2.1
to select a person and follow them through the clip, or draw a rectangle, ellipse
or polygon mask by hand. The cutout can overlay the current video in Prepare
and fullscreen output, with its own Single through 8× layout.

![Cutout Studio reviewing an animated test mask over a second video](screenshots/cutout-studio.png)

The screenshot shows the manual mask editor. Automatic selection needs the
optional MLX runtime described below.

## Draw, track and review a subject

1. Choose the source video and set **Source In/Out** (0.1–90 seconds).
2. Scrub to a clear frame. Press **Draw around subject**, then drag a loose loop
   around the subject in the preview and release. Keep the loop tight enough to
   exclude nearby people; its bounds tell SAM which person to segment.
3. Click **Create mask & track**. SAM 2.1 refines the region into a soft,
   per-pixel silhouette and tracks it both ways from the playhead. The job runs
   offline; the live output is not changed.
4. A green contour is drawn over the subject on every frame. Play, scrub or use
   the frame-step buttons to inspect it. The original gold loop remains visible
   at its frame so you can compare the prompt with the generated result.
5. If tracking slips, scrub to a difficult frame and open **Optional
   corrections**. Add a **Keep** click on the subject or **Remove** click on the
   background, then click **Create mask & track** again. **Clear prompts**
   returns to the manual mask.
6. The new project starts with a five-second range for quick review. Once the
   subject prompt looks right, click **Create mask for whole video** to set In to zero,
   Out to the source end, and rerun tracking for the full clip (up to 90 seconds).
7. Review the full-range contour, then click **Create cutout effect**. The asset
   uses the tracked range, so after creating the full-video mask it covers the whole clip.
   Background choice is only used by the optional flattened mix.
8. Return to **Prepare**, choose the cutout in **Cutout overlay**, and select its
   independent layout. It follows play/pause and is sent to fullscreen output.

The model needs an Apple Silicon Mac with a working Metal device and a separate
Python 3.14 environment. On first run, the model checkpoint is downloaded into
the configured Hugging Face cache. Tracking is limited to the selected 90-second
range at 30 fps and up to 1280 pixels on the longest side. Busy, low-light or
occluded scenes may need extra correction clicks. Long clips are processed in
short overlapping chunks to keep memory use bounded. Fine hair matting and spill
removal are not included.

## Prepare a mask

1. Choose **Choose source video** and select a library thumbnail. Search by
   video name or tags if needed. Give the cutout a recognisable name.
2. Set **Source In/Out**. The editor supports 0.1–90 seconds. All mask
   keyframe times are measured from Source In, not from the original file start.
3. Choose **Rectangle**, **Ellipse** or **Polygon**. Changing shape replaces
   its keyframes after confirmation; **Undo** restores the previous mask.
4. With **Edit mask** checked, drag the handles to reshape it. Drag inside
   the mask to move it. A polygon starts with six points: double-click near an
   edge to add another point; click a handle and press Delete to remove it.
   Point insertion/removal applies to every keyframe to preserve interpolation.
5. Scrub to another time, or use **−1 frame / +1 frame**. Dragging the shape
   here creates a keyframe. Points and visibility interpolate linearly between
   keyframes. After the final keyframe the mask holds its last shape.
6. Click a keyframe button to return to it. **+ Keyframe here** saves the
   current interpolated shape; **Remove keyframe** removes it. The initial
   keyframe stays at zero. Up to 300 keyframes and 32 polygon points are supported.
7. **Edge feather** softens the drawn boundary. **Visible amount at playhead** is
   keyframed: use zero to hide a subject when they leave the frame. Undo/Redo
   restores project edits within the current session.

Changing Source In keeps manual mask times relative to the new start. Shortening
Out removes keyframes beyond the shortened range; Undo restores them. Tracked
masks must be regenerated after changing the source range.

## Review over a background

Choose an optional **Background video** by thumbnail. It fills the foreground canvas,
cropping its edges when necessary, and loops from its own start at normal speed.
The foreground uses the selected source range. Play/Pause controls both preview
videos; scrubbing maps the background to the same cutout-local time.

**Use black background** clears the background video. Without a background
video, **Review backdrop** offers checkerboard, black or white for inspecting
the mask edge. The alpha cutout is independent of this background. The
checkerboard is a review aid and is never part of the transparent asset.

Clear **Edit mask** to review the clean composition. Feathering softens a drawn
edge; it does not recover individual hairs, remove colour spill or identify
occluded body parts.

## Save, prepare and reuse

**Save project** keeps the editable mask without rendering. Saved cutouts appear
in the right-hand list and can be reopened after restarting the application.
Saves use revisions; a conflicting save from another screen is rejected rather
than overwriting it. Unsaved navigation prompts before discarding edits.
Each saved row has **Open**, **Rename**, and **Delete** actions. Projects without
a prepared thumbnail use the source video's thumbnail. Failed projects remain
available for review or deletion.

**Create cutout effect** saves the latest project and queues an offline render.
The worker generates frame-aligned masks, a transparent VP9/WebM foreground,
a transparent thumbnail, and an optional flattened MP4. Progress and Cancel
remain available while work runs. Jobs are serialised to avoid competing
encoders. Reloading the page and reopening a project reconnects to an active
job. After a backend restart, interrupted jobs can be prepared again from the
saved mask; processing does not yet resume from a partially encoded file.

Cancel or failure keeps the saved project and its previous successful render.
Editing after preparation does not silently update that render: the prepared
revision is shown, and **Create cutout effect** generates a replacement. Earlier
successful render folders are retained; automatic cleanup is not implemented.

The main output page lists prepared transparent assets in **Cutout overlay**.
Choose a separate layout from Single, Dual, 3×, 4×, 6× or 8×; the current base
video layout remains independent. Overlay selection and layout are broadcast to
fullscreen output. A flattened composition remains available under **Optional
flattened background mix** when an ordinary MP4 is useful; it is not the normal
cutout asset.

Prepared assets are silent, 30 fps, SDR, with a maximum of 1280 pixels on the
longest side. To change a mask, reopen the saved project and create the effect
again. The WebM alpha asset is intended for Chromium based playback; confirm
support on the target show machine before relying on it for a performance.

## Storage and dependencies

Original source and background files are read only. Private preparation does
not send commands to live output. Generated data stays under `cutouts/`, excluded
from Git:

```text
cutouts/<project-id>/project.json
cutouts/<project-id>/job.json
cutouts/<project-id>/<render-id>/manifest.json
cutouts/<project-id>/<render-id>/masks/000000.png …
cutouts/<project-id>/<render-id>/packed.mp4
cutouts/<project-id>/<render-id>/mixed.mp4
cutouts/<project-id>/<render-id>/thumbnail.png
```

The manifest records the exact project revision, source/background fingerprints,
dimensions and frame timing. A source that changes during preparation invalidates
the render. The packed stream pairs RGB and grayscale matte in one video for
future synchronised foreground playback; it is not a transparent MP4 export.
The Library copy is named `cutout_<project-id>_<render-id>.mp4` and never replaces
an original or a different existing file.

Manual preparation uses the app's working FFmpeg, its companion ffprobe, and
Python Pillow. The SAM worker runs in a separate Python 3.14 environment so the
main server and its dependencies do not change. Create it once on Apple Silicon:

```sh
python3.14 -m venv .runtime/cutout-mlx
.runtime/cutout-mlx/bin/pip install -r requirements-cutout-mlx.txt
```

Set `CLUB_MLX_SAM_PYTHON` to `.runtime/cutout-mlx/bin/python` when starting the
server. Set `CLUB_MLX_SAM_CACHE` to a persistent model cache directory if you
want the downloaded checkpoint outside Hugging Face's default cache. The model
runtime is optional; manual masks do not need it. The server currently falls
back to `/private/tmp/club-mlx-sam-env/bin/python` and
`/private/tmp/club-cutout-model-cache` for the isolated local development setup.

See the [full delivery plan](design/video-cutouts.md) for edge refinement and
the independent live mixer.
