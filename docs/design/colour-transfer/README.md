# Video colour transfer design

Design proposal · 22 November 2026 · first delivery implemented 23 November 2026.

**Working feature:** custom/named palettes, frozen donor-frame and range colours,
saved animated donor tracks, actual moving colour glass, saved looks and independent playlist colour
changes are now in the application. Animated timing includes offset, speed,
loop/hold and a loop-join blend. See the [operating guide](../../colour-palettes.md).
Donors are chosen visually from a searchable thumbnail grid. Smooth colour-cue
crossfades below remain proposed work. The standalone preview is retained as a
design experiment; the operating guide describes the implemented controls.

**Recommendation:** introduce a separate **Colour palette** stage that keeps a
video's movement and detail while mapping its brightness to chosen colours.
Offer a dropdown of colour families, metal tones and neutrals, an unrestricted
custom colour picker, and a palette sampled from a second video. Add animated palettes and moving colour fields after the shared
rendering and playlist behaviour are reliable.

The [interactive preview](index.html) demonstrates actual brightness mapping on
existing library stills or a video you choose. It includes editable colours,
strength, tonal balance and a frozen palette extracted from a second local
image or video. Files stay in the browser. This is a design experiment, not the
app's live controller; it does not save playlists or send anything to output.

![Interactive palette preview with a gold portrait](preview-desktop.png)

### Try the preview

Serve the repository as static files in a separate terminal:

```sh
python3 -m http.server 8013 --bind 127.0.0.1 --directory /Users/antonyjoyce/git-repos/club_visuals
```

Then visit [the colour preview](http://127.0.0.1:8013/docs/design/colour-transfer/)
in your browser. This separate, read-only documentation server does not replace
the app at port 8008. Stop it with Ctrl+C. Use HTTP rather than opening the HTML
directly: browser security can block local-file images from WebGL textures.

## What the effects would look like

| Mode | What happens | Best use |
| --- | --- | --- |
| Palette by brightness | Turn the source into a tonal signal, then assign colours to shadows, midtones and highlights. The same brightness gets the same colour everywhere. | Gold dancers, blue portraits, red silhouettes, or a multicolour look borrowed from another clip. Recommended default. |
| Moving colour field | Keep the subject's lightness and take colour from the corresponding position in a second playing video. Only the donor's colour is transferred. | Colour flowing across faces, bodies and clothing while their detail and movement remain visible. |
| Match overall grade | Transfer overall colour statistics while retaining more of the original colour relationships. | A more natural cinematic match between clips. Later extension rather than the first creative effect. |

These are different interpretations of borrowing colour. Simply placing a
semitransparent second video over a greyscale video also introduces its shapes
and brightness, which can obscure the people. The first two proposed modes
transfer colour information without that ordinary video overlay.

The brightness approach is a gradient map: dark pixels select the start of a
colour ramp and light pixels select its end. Adobe describes the same tonal
mapping principle in its [Gradient Map documentation](https://helpx.adobe.com/photoshop/desktop/adjust-color/color-effects-techniques/apply-special-color-effects-to-images.html).
Global statistical transfer is a different established technique, described by
[Reinhard and colleagues](https://users.cs.northwestern.edu/~bgooch/PDFs/ColorTransfer.pdf).
Neither method knows which object is skin, clothing or background.

### Custom palettes

The **Colour palette** dropdown offers Red, Orange, Amber, Yellow, Lime, Green,
Emerald, Mint, Teal, Turquoise, Cyan, Sky blue, Blue, Navy, Indigo, Violet,
Purple, Magenta, Pink, Rose and Brown; Gold, Silver, Copper, Bronze and Rose
gold; and White, Ivory, Grey and Black. **Choose any colour** opens a colour
picker to generate a ramp for any RGB colour, including colours between the
named choices. Every ramp remains editable.

Gold, Blue and Red were examples, not the complete palette catalogue. These
example ramps have five editable stops, shown from shadows to highlights:

| Palette | Colours |
| --- | --- |
| Gold | `#080503` → `#492308` → `#AA650B` → `#E8B83F` → `#FFF0B0` |
| Blue | `#020711` → `#092C61` → `#155BD5` → `#40A9EE` → `#C8F0FF` |
| Red | `#100204` → `#4A0718` → `#B61632` → `#EF453C` → `#FFD6BE` |

At 100% strength, the source's original hues disappear and all pixels follow
the ramp. Lower strength mixes original colour back in. A monochrome ramp can
keep every stop within one hue family, including tinted highlights; pure white
is optional. **Protect black** replaces the first stop with black and fades into
the next stop, so dark backgrounds can remain dark.

Gold is a gold colour treatment. It will retain existing highlights and depth,
but creating new metallic reflections requires a separate lighting/material
effect. This distinction matters for flat, evenly lit footage.

## Operator workflow

### Prepare a video

1. Select a video and open the collapsed **Colour palette** section beside the
   existing colour/effect settings. The main viewer remains prominent.
2. Turn it on and choose **Preset**, **Custom**, or **Another video**.
3. Choose a colour from the dropdown, use **Choose any colour**, or edit the ramp. Compare **Original**,
   **Greyscale**, and **Result** without changing the saved setting.
4. Set strength and tonal balance. Use the advanced black/white points only
   when the source has a restricted brightness range.
5. Save the palette, save a video look, or add the look to a playlist. Audition,
   Save and Send retain the app's separate actions.

The ramp supports 2–8 stops. Select a stop to change its colour and position;
Add inserts one between neighbours, Remove keeps the two endpoints, and
Reverse reverses the colour sequence. Colour inputs, positions and names are
keyboard accessible. Every control has a hover hint and a visible label; touch
users can open a short help description.

### Borrow from another video

Choose a donor using the existing searchable, newest-first library picker. It
gets a small, muted preview with its own scrub control. The subject video keeps
its own transport. A donor is always read from the original media, without
recursively applying its saved effects.

**Freeze this frame** extracts a stable ramp from the chosen donor frame and
copies its colours into the look. The donor video can then be removed without
breaking that frozen look. The implemented **Use range colours** creates a
stable summary, **Animate range colours** saves a sampled palette track, and
**Use moving colour glass** transfers actual playing donor pixels. The last
option needs the donor file during playback.

The extracted ramp is always visible and editable. Dark donor borders are
excluded by default. The operator can include dark colours again or choose
another frame. Extraction samples dominant colours; it cannot promise to
reproduce every colour in a complex donor or transfer red clothing specifically
onto clothing in the subject.

### Edit a playlist

Add a **Colour** row beneath layout/framing and VFX/logo/text cues. Its blocks
show the palette name and a small gradient strip. The inspector displays the
selected block's time range and complete colour settings.

- The entry's `colourGrade` is its initial state. A **Change at playhead** action
  creates a complete `colourCues` snapshot at that clip-local time.
- Clicking a block selects and previews that exact composition. The play
  button plays the playlist from its playhead, using the same resolved colour
  state. Colour changes do not silently alter layout, orientation or VFX.
- Each cue defaults to a cut. An optional transition duration crossfades the
  two graded versions of the same source frame. This avoids ambiguous matching
  between palettes with different stop counts. Overlapping fades are clamped
  to the next cue; at most two colour states are evaluated at a time.
- Scrubbing, undo, redo, duplicate, reorder, save/reload and Show Builder
  generation preserve colour settings. Reset affects the selected colour
  block; it does not reset every look in the playlist.

Existing numeric hue/saturation/contrast controls remain available. Their
effect precedes palette mapping. At full palette strength, a hue rotation on
the original source may have little visible effect; the editor explains this
and offers **Neutral source adjustments** as an explicit action.

## Rendering design

### One shared stage

```text
Decoded subject video
  → existing source colour adjustments
  → ColourPipeline, once per source frame
  → framing, orientation, layout and dust edges
  → trails and VFX, with optional 3D logo or text
  → clip transition
  → captions and output

Raw donor → palette extraction/cache → ramp texture ─┘
```

The initial scope is **source colour**, so the same recoloured subject feeds
every panel, kaleidoscope and ordinary logo reflection. Kaleidoscope, camera
motion and the 3D logo can continue together because this is an independent
stage, not another mutually exclusive VFX scene. Camera-mask geometry is
unchanged; the picture it reveals can be recoloured.

An independently chosen logo-reflection video keeps its own colour. A later
explicit **Colour reflection source** option can reuse the pipeline for it.
Captions remain readable. Empty layout space remains black and dust edges are
applied after colour mapping, so a colourful ramp cannot fill the whole black
canvas. Downstream effects and transitions may generate colours outside the
palette; strict whole-output recolouring would be a separate future master
stage, with different treatment of text and reflections.

### Brightness mapping algorithm

1. Interpret decoded, colour-managed SDR input consistently across render
   paths and convert display RGB to linear sRGB.
2. Compute perceptual lightness `L` using OKLab, then calculate
   `u = pow(clamp((L - blackPoint) / (whitePoint - blackPoint), 0, 1), gamma)`.
   Require `whitePoint - blackPoint >= 0.02`. Lower gamma brightens the mapped
   tones; higher gamma darkens them.
3. Sample a 1,024-entry colour ramp indexed by `u`. Build it only when stops
   change, interpolating in OKLab and reducing chroma for out-of-gamut colours
   before the final sRGB conversion. Reverse changes the ramp, not video time.
4. Mix the mapped and original colours in linear RGB using strength. Bypass
   the stage entirely when disabled or strength is zero.

OKLab conversion and interpolation are documented in
[W3C CSS Color 4](https://www.w3.org/TR/css-color-4/#ok-lab). A texture lookup is
a suitable implementation for a fixed ramp; NVIDIA's
[GPU Gems chapter on colour lookup tables](https://developer.nvidia.com/gpugems/gpugems2/part-iii-high-quality-rendering/chapter-24-using-lookup-tables-accelerate-color)
describes the underlying GPU technique. The proposed shader performs this
lookup without reading the full subject frame back to the CPU.

The processing preserves spatial detail because it changes each pixel's
colour rather than blurring neighbouring pixels. Tone compression can still
reduce visible contrast. Black/white points, gamma and well-spaced ramp stops
give the operator control over that tradeoff.

### Extracting a stable palette

Downsample the donor to 96×54 pixels with its aspect ratio preserved. Exclude
transparent pixels and detected letterbox borders. Quantise/sample the
remaining colours, then cluster 5–8 colours in OKLab using deterministic
initialisation. Sort the resulting colours by lightness and propose stop
positions from their lightness distribution. Retain the actual cluster
colours; do not turn the entire palette into its average hue.

Flat, black-only or single-colour donors must produce a finite, editable ramp
with a clear message. A small donor luminance range does not justify extreme
gain. Use editable dark/light anchors when required and label them as added
anchors rather than colours found in the donor.

For animated palettes, sample initially at four updates per second, match new
clusters to previous clusters, and smooth their colours over a configurable
0.2–2 seconds. Interpolate ramp textures between updates. Sorting each frame
independently can swap similar clusters and cause flashes, so cluster identity
and scene-cut behaviour require explicit handling. These rates are proposed
starting points for profiling, not established limits.

### Moving colour field

Implemented as **Use moving colour glass** on 23 November 2026. The shared pass
uses the source frame's lightness and actual donor-frame chroma. Donor selection
uses thumbnails; independent positioning, softness and timing are editable in
Prepare, playlist colours and Show Builder. Output and capture use the same
pass. See [validation](validation.md) for functional results and remaining
physical-device performance checks.

Convert both videos to OKLab. Preserve subject `L` and take donor `a,b` from
matching normalised coordinates. Strength scales the donor chroma and blends
the result; gamut mapping keeps it displayable. Offer donor scale, position,
rotation, chroma strength and colour-field softness. Softness filters only
the donor's chroma field, leaving subject lightness/detail sharp.

This mode needs two simultaneously decoded videos. A donor face does not align
automatically with a subject face, and a neutral donor produces little colour.
It is a moving light/colour effect rather than semantic colourisation. Body
tracking, skin protection, background removal and AI colourisation are separate
extensions.

### Time and repeatability

Use clip-local playlist time as the colour clock. Donor time is
`in + wrap(offset + localTime * rate, out - in)`, with zero-based offset and
validated ranges. It is independent of subject playback speed. Pause, restart,
scrub and export all evaluate this same clock. Donor audio is never played.

A smoothed live analyser depends on its previous frames, so merely seeking a
donor to a timestamp cannot reproduce a saved look. For **Follow donor
colours**, analyse into a timestamped palette track, then sample that track
deterministically during review and output. Store the analysis version, donor
fingerprint, sample rate, smoothing settings and track. Blend the loop seam
only when explicitly selected. Discard stale asynchronous results after seeks
or source changes using generation tokens.

Until analysis is ready, show the embedded frozen fallback with a small status
indicator. A missing donor uses that same fallback rather than blanking the
subject. The moving-field mode needs the actual video and should explicitly
report fallback use. A truly live camera donor cannot be replayed identically
unless its colour track or video is recorded; defer that source in the first
delivery.

## Data and compatibility

Store the feature separately from today's numeric `effects` object. Initial
schema shape:

```json
{
  "colourGrade": {
    "version": 1,
    "enabled": true,
    "mode": "palette",
    "strength": 1,
    "blackPoint": 0,
    "whitePoint": 1,
    "gamma": 1,
    "protectBlack": true,
    "palette": {
      "name": "Gold",
      "stops": [
        {"at": 0, "colour": "#080503"},
        {"at": 0.25, "colour": "#492308"},
        {"at": 0.5, "colour": "#AA650B"},
        {"at": 0.75, "colour": "#E8B83F"},
        {"at": 1, "colour": "#FFF0B0"}
      ]
    },
    "source": {"kind": "custom"}
  },
  "colourCues": []
}
```

Each later cue is `{at, fadeSeconds, grade}` with a complete validated grade.
Entry state applies from zero; the last cue at or before the playhead wins.
Reject duplicate cue times on save, require `0 < at < clipDuration`, and keep
the entry's initial grade as the sole state at zero. During a fade, evaluate the preceding
state and incoming state on the same subject frame. Missing `colourGrade`
means disabled; old playlists keep their current appearance. Unsupported
future versions must report an incompatibility rather than partially applying
unknown fields.

Frozen donors set `source.kind` to `video-frame` and record filename and frame
time for provenance; copied stops remain sufficient for rendering. Animated
donors additionally store the range, offset, rate, fingerprint, analysis
settings, palette-track reference and an embedded fallback ramp. Resolve media
through the existing compatible-video URL mechanism, including iPad playback.

Save reusable palettes in a new, atomically written `colour_palettes.json`
alongside other application metadata, with IDs, names, revisions and validated
stops. Copy a palette's values into looks, playlist entries, cues and Show
Builder bricks; its ID is provenance, not a live dependency. Updating a named
palette offers an explicit **Update selected uses** action. Original videos
remain untouched; captures bake the selected appearance into a new video.

Validate finite numeric values, strength 0–1, gamma 0.25–4, 2–8 ordered stops,
hex sRGB colours, fixed endpoints and bounded metadata. Donor filenames must
resolve to library files, never arbitrary paths or remote URLs. Palette-track
size and cache lifetime need limits; large tracks belong in the cache rather
than repeated inline JSON. Palette extraction versions make caches invalidable.

## Repository integration

Source reviewed on 22 November 2026. These are implementation responsibilities,
not changes made by this design study.

| Area | Required work |
| --- | --- |
| New `colour_settings.js` | Shared defaults, normalisation, schema/version rules and cue evaluation. Match server-side validation. |
| New `colour_pipeline.js` | Source-to-canvas GPU pass, ramp generation, bypass and context-loss recovery. One coloured source per frame, reused by all panels. |
| New `colour_source.js` | Donor lifecycle, compatible URLs, palette extraction, fingerprints, clock and deterministic tracks. Reuse lessons from `reflection_video.js`, which already owns a muted auxiliary video, but do not copy its direct `/video/` URL assumption. |
| `index.html` | Cover the direct preview, `renderVfxFrame`, `drawCompositeFrame`, logo-render source, `drawTimelineFrame` and `drawTimelineComposition`. Resolve grade before drawing; reset it on clip changes. Existing `applyPlaylistColour` only manages numeric filters and trails. |
| `output.html` and clean host output | Use the same pipeline for ordinary video and `renderOutputVfx`. Hydrate grade and clock from state snapshots and SSE commands. |
| Framing and VFX | Keep `video_framing.js` responsible for geometry/dust. Feed recoloured frames into the existing VFX engine; do not implement this only as a VFX shader scene. Clear or transition feedback buffers at colour cues so previous colours do not leak unexpectedly. |
| Editor and timeline | Add compact palette controls, tooltip/help text, independent Colour blocks, audition and history. Include grades in saved looks and cue copies. |
| `server.py` | Add palette storage/API and explicit preset/playlist validation. `save_video_presets` currently whitelists fields and would otherwise discard the new settings. |
| `ui-redesign/show-models.js` | Update step validation and fresh-entry generation, which explicitly enumerate fields. Preserve grade in bricks and generated sections. Replacing subject media keeps the selected colour look and independent donor, but resets subject-specific trim as appropriate. |
| Capture and still generation | Include standard, portrait/social and logo captures, fullscreen, private auditions and timeline thumbnails. Cache thumbnails using the resolved grade, donor/track fingerprint and cue time. |

The direct DOM/CSS-filter preview must switch to the shared rendered surface
while colour mapping is active. Otherwise CSS preview and Canvas capture can
disagree. With the feature off, preserve the current bypass. Rendering must
continue without a donor after a frozen palette has been extracted.

## Performance and delivery

The main cost of a frozen palette is one extra texture pass. It needs no
ongoing donor decoding or full-frame CPU readback. Animated extraction reads
only the small donor sample. Run sampling against new donor frames using
[`requestVideoFrameCallback`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)
where available, with a throttled fallback; do not reanalyse identical frames.

Target SDR 1080p at the app's normal frame rate on the show Mac, with adaptive
private-preview resolution on iPad. An initial GPU budget target is 1–2 ms for
the colour pass, to be measured with the real VFX/3D stack. This is not a
benchmark result. A 1080p RGBA8 surface is approximately 7.9 MiB; share surfaces
across tiles and release unused donors. A donor, independent logo reflection,
and transition can add several simultaneous decoders, so test that combination
before offering live mode as a default. Initial colour support is SDR sRGB;
HDR/wide-gamut sources need an explicit normalisation policy.

| Delivery | Scope | Completion gate |
| --- | --- | --- |
| 1 | Full colour dropdown, any-colour picker, custom 2–8 stops, frozen donor-frame extraction, shared renderer, saved looks and Colour timeline cues. | Both requested core workflows work in preview, playlist, output and capture. |
| 2 | Stable whole-clip extraction, saved palette management, timestamped animated donor palettes and soft cue transitions. | Arbitrary scrubbing, looping and recording reproduce the same colours. |
| 3 | Moving colour field with independent donor framing and softness. | Detail stays sharp, donor clocks are correct and simultaneous VFX/logo playback meets the measured performance budget. |
| Later options | Overall grade matching, skin masks, palette imports such as `.cube` LUTs, live-camera donors and a whole-output colour stage. | Separate design and validation; none required for the first two user workflows. |

Current delivery status: 1 is implemented; 2 is implemented except soft cue
transitions; 3 is implemented and functionally verified. Combined-stack device
performance targets remain unmeasured. Person selection/background removal
now has a separate [offline cutout delivery plan](../video-cutouts.md).

### Acceptance checks

- Every dropdown palette and arbitrary custom colours produce their intended hue families at full strength on
  portraits and dancers. Original/greyscale/result comparison is immediate.
  Strength zero and disabled use the existing appearance.
- Neutral ramps, saturated complementary stops, flat donors, dark donors,
  malformed values and out-of-gamut interpolation produce valid finite pixels.
  Edges remain sharp; no source blur or deliberate digital smearing is added.
- The same paused frame and settings agree across private preview, fullscreen,
  timeline review, clean output and captured SDR video within a documented
  decode/encoding tolerance. Test portrait and all supported tile layouts.
- Colour and layout/VFX changes at different times remain independently
  editable. Play, scrub, restart at virtual In, clip switch and cue boundaries
  do not inherit stale settings or a previous donor.
- Palette snapshots survive save/reload, undo/redo, duplication and generation.
  Renaming or editing a reusable palette does not silently change saved shows.
  Old playlists and missing donors have the specified fallback behaviour.
- Frozen and animated palettes coexist with camera motion, kaleidoscope,
  chrome on black, independent reflections, 3D text and portrait captures.
  Background black and captions retain their intended treatment.
- Profile normal playback and worst-case transitions with the actual show
  stack on Mac and iPad. Use disposable isolated Chrome for automated browser
  checks; do not access the personal Brave profile.

## Preview scope

The accompanying preview runs a WebGL2 brightness-to-ramp pass, uses OKLab
ramps with chroma reduction for gamut limits, and can extract five approximate
dominant colours from a local donor frame. Its uniform stop positions and
small, deterministic clustering are simplified design choices. It demonstrates
the first delivery's visual principle, not the proposed temporal analyser,
playlist integration, moving-field mode, export or measured production speed.

Default imagery reuses already tracked library stills. No original videos,
new personal media, server settings or saved shows are bundled or modified.
