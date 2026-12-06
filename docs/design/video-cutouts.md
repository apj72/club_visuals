# Offline video cutouts and vision mixing

Requested 23 November 2026. **Implemented: manual masks, local SAM 2.1
selection/tracking, transparent VP9 foreground preparation, and a basic live
overlay with independent tiling.** Advanced foreground controls and full
playlist editing parity remain planned. See the [operating guide](../video-cutouts.md).

Prepare a reusable foreground from an ordinary video: select a dancer, generate
a mask that follows them, correct the result, then overlay the dancer on an
existing video. Preparing the mask can take time offline; playback should use prepared
media without running a segmentation model during the show.

## The workflow

1. In Library, select a video and choose **Prepare cutout**. Set In/Out and choose
   a useful frame. Start with short clips rather than processing an entire file.
2. Scrub to a clear frame and draw a loose loop around the dancer. The loop
   identifies the subject for SAM 2.1; optional **Keep** and **Remove** clicks
   add or exclude pixels when needed.
3. **Create mask & track** generates per-frame masks in a background job, with progress,
   cancellation and a resumable project. Starting from the middle tracks both
   backwards and forwards. The source remains unchanged.
4. Review the generated contour over the video while scrubbing, stepping by
   frame or playing. Contour images are available at every processed frame.
   Add correction points on problem frames,
   then regenerate the affected interval. Keep previous approved results until
   the replacement job succeeds.
5. Adjust edge feather, small inward/outward edge shifts and colour spill.
   Offer a separate edge-refinement pass for fine detail. Selection masks alone
   do not guarantee natural hair, transparent fabric or motion-blurred edges.
6. **Create cutout effect** renders a transparent VP9 foreground while retaining
   the editable mask project.
7. In Prepare, select it in **Cutout overlay** and choose an independent layout.
   The basic overlay follows base play/pause and is broadcast to fullscreen
   output. Independent timing, position, scale and colour treatment remain planned.

Simple rectangle, ellipse and polygon masks are also useful for shaped video
windows. Provide feathering and keyframed points/position; these do not require
an AI model. They complement person selection rather than pretending to track
a dancer automatically.

## Mask generation

Prototype promptable video segmentation using SAM 2.1: its documented video
predictor accepts points/boxes, propagates masks through a video and supports
further prompts. That matches selecting a particular dancer and correcting
tracking. See the [official video example](https://github.com/facebookresearch/sam2#video-prediction).

This is a candidate, not a benchmark or a final dependency choice. First test
representative dancing, camera movement, occlusion, similar clothing and people
crossing on the intended Mac. Check CPU/Apple GPU execution and memory use in
an isolated worker environment before promising processing times. The official
installation has substantial PyTorch/model requirements and CUDA-oriented
optimisations; do not assume the documented GPU speed applies to this machine.
See [upstream installation notes](https://github.com/facebookresearch/sam2/blob/main/INSTALL.md).

Segmentation identifies the selected area; alpha matting estimates partial
coverage at edges. A feather slider softens a contour but cannot recover hair
or undo an incorrect identity switch. Record corrections as editable prompts
and allow a manual polygon override for difficult intervals. When the dancer
leaves the frame, the mask must become empty, not switch to another person.

No model or additional environment has been installed for this design. Pin the
chosen model/code revision and verify its licence before implementation.

## Prepared assets and storage

Use a cutout project directory, addressed by an asset ID rather than a filename:

```text
cutouts/<asset-id>/
  project.json            # source identity, timing, prompts and job revisions
  masks/                  # canonical frame-aligned grayscale masks
  matte.mp4               # derived review/playback matte
  packed.mp4              # derived RGB and matte in one synchronised stream
  thumbnail.png           # transparent foreground preview
```

This is a proposed layout. Keep generated assets outside Git. Project metadata
records source fingerprint, original dimensions/rotation, exact source time
mapping, output frame timestamps/rate, prompts and correction intervals,
mask/refinement parameters and model/version. All paths are validated under
managed asset roots; partial jobs write to staging and publish atomically.
Deleting a project and deleting original media remain separate explicit actions.

Retain canonical masks for re-editing. For live browser playback, prototype one
packed video containing colour in one region and its grayscale matte in another.
A shader samples both and composites over an independent background. A single
decoder keeps colour/mask frames paired through seeks, loops and speed changes.
Test packed dimensions, edge quality and hardware decoder limits before choosing
it over separate source/matte videos with explicit synchronisation.

An ordinary MP4 export cannot be treated as a transparent cutout. Offer a
flattened MP4 for a fixed chosen background; transparent WebM/ProRes exports can
be optional, subject to actual browser/consumer compatibility tests. The app's
own prepared asset should not depend on cross-browser alpha-codec support.

The mixer uses premultiplied alpha consistently to avoid dark edge halos:
`result = foreground × alpha + background × (1 − alpha)`. Apply source colour
effects before compositing so the moving colour glass can recolour just the
dancer. Whole-scene VFX and logo/text overlays run afterwards. Foreground
zoom-out dust, if selected, multiplies its alpha rather than introducing black.

## Playback and editing contracts

- Save foreground/background references and complete timing/framing snapshots
  in video looks and playlist cues. Scrubbing restores a deterministic result.
- A foreground may loop, play once/hold or use a virtual In/Out. Mask and colour
  always share the same source-time mapping, including reverse/bounce if enabled.
- Background timing is independent. Pause freezes both clocks; Restart and
  seek prepare the matching foreground/matte/background frames before review
  or recording begins.
- Missing or incomplete assets show a clear status and leave the background
  visible. Do not silently render the original rectangular dancer video.
- Preparation jobs never take over live output. Apply, Save and Send retain
  the existing separation between private editing and playout.

## New deliverables

- [ ] **Cutout asset and offline job foundation:** validated project schema,
  short-clip trim, queued work, progress/cancel/resume and atomic publication.
- [x] **Manual shape masks:** rectangle, ellipse and polygon editor, feathering,
  keyframes, checkerboard review and saved reusable cutouts.
- [x] **Dancer selection and tracking:** local MLX SAM 2.1 worker, freehand
  outline prompts, positive and negative correction clicks, bidirectional
  propagation and per-frame contour review.
- [ ] **Edge review and refinement:** frame stepping, comparison backgrounds,
  feather/erode/expand/spill settings, temporal quality checks and overrides.
- [x] **Basic live foreground overlay:** transparent foreground generation,
  independent Single–8× tiling, preview and fullscreen output state.
- [ ] **Advanced live foreground controls:** independent timing, framing,
  opacity and foreground-only colour glass/palettes.
- [ ] **Playlist parity:** full editable cue state and saved looks. Basic
  fullscreen overlay state is implemented; playlist persistence and recording
  parity still need review.
- [ ] **Packaging and guidance:** model setup, storage/cleanup, transparent or
  flattened export choices, illustrated instructions and a worked dancer demo.

## Acceptance gates

### First-stage results · 23 November 2026

The cutout project store, private `/cutouts` workspace and serial offline worker
are implemented. Saved revisions retain shape points, visibility and keyframes;
preparation publishes RGB/matte playback media, canonical mask PNGs, a transparent
thumbnail and a flattened mixed video atomically. Source/background fingerprints
are checked. Cancel/failure retains the last successful render. An interrupted
job can restart from its saved project; partial-encoding resume is still pending.

An isolated Chrome test drew/edited polygon points and rectangular keyframes,
verified undo/redo and preview pixels, encoded actual moving-mask/background
frames and decoded them for comparison. Save/reload, repeat-safe library import,
transparent thumbnail alpha, queued cancellation, missing-background retention,
original-file hashes, no playout writes and desktop/tablet/phone bounds passed.
The pure geometry tests compare Python and JavaScript interpolation and check
feathering, hidden frames, invalid projects and revision conflicts. No automatic
segmentation model was installed or tested in this stage.

Validation: **137 Python tests and 71 subtests**, **71 JavaScript tests**, and
the isolated `ui-redesign/check_cutouts.py` real-media browser/export check passed.
The existing viewer/Library layout regression also passed after adding the
Library-only entry point. Screenshots were inspected in disposable Chrome.

### Remaining gates

Use licensed/local sample clips with hair, fast limbs, overlapping people and
the selected dancer leaving/re-entering the frame. Review at full resolution
and record failure cases rather than hiding them with a demo-friendly clip.
Measure preparation time/memory and live decoder/frame-rate budgets on the
target Mac before setting advertised limits.

Verify masks stay paired with colour after arbitrary seeks, saved/reloaded
virtual ranges, loop boundaries, speed/reverse changes and different output
aspect ratios. Compare decoded recorded frames with preview/output, including
alpha-edge pixels. Confirm cancellation/crash recovery retains the last good
asset, missing references are safe, original media is unchanged and preparing
a new cutout leaves a running show untouched.
