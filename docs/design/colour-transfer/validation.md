# Colour preview validation

Checked on 22 November 2026 in headless Google Chrome using a disposable
Playwright browser profile and a temporary static server. The personal Brave
profile and the running application were not accessed.

## Visual and interaction checks

- All 30 named dropdown palettes generated valid five-colour ramps. Gold,
  Blue and Red produced three distinct rendered results. The unrestricted
  colour picker generated a custom ramp, and Reset restored it after reversal.
- Original and greyscale comparisons worked. Greyscale output had equal red,
  green and blue channels. Zero strength matched the original pixel output.
- Custom swatches, tonal balance, reverse, reset and Protect black were
  reviewed. The captured desktop view is [preview-desktop.png](preview-desktop.png).
- A generated five-colour donor image yielded five distinct palette colours.
  A black donor reported insufficient colour without replacing the palette.
- A generated three-second MP4 played, paused and sought correctly. A second
  MP4 could be scrubbed independently and sampled as a frozen donor palette.
- Replacing an uploaded subject video with a bundled still reset the transport.
- Desktop 1440×1100, iPad landscape 1194×834, iPad portrait 834×1194 and phone
  390×844 layouts had no horizontal overflow. Desktop and phone screenshots
  were visually inspected.
- JavaScript syntax validation passed, and the browser checks raised no page
  errors.

These checks validate the standalone experiment. They do not establish an app
integration result, device performance budget, capture colour accuracy or
temporal palette stability. Those gates are defined in the design.

## First application delivery

Implemented and checked on 23 November 2026. The app now has the palette
dropdown, arbitrary RGB colours, 2–8 editable stops, tonal controls, frozen
library donor extraction, reusable palette storage, saved video looks and an
independent Colour playlist track. The original design preview remains separate.

| Check | Result |
| --- | --- |
| `node --test test_colour_settings.cjs test_source_range.cjs test_video_framing.cjs test_camera_motion.cjs test_effect_catalog.cjs test_logo_motion.cjs test_vfx_layers.cjs ui-redesign/show-models.test.cjs` | 60 passed, including six new colour contracts. |
| `python3 -m pytest -q --ignore=test_server.py --tb=short` | 130 passed and 69 subtests passed. |
| `python3 ui-redesign/check_colour_palettes.py` | Passed with generated media and isolated settings. |
| `python3 ui-redesign/check_show_builder.py` | Existing generation, draft Apply/Reset, playback, editing and responsive workflows passed. |
| `python3 ui-redesign/check_saved_logo_preview.py` | Existing private 3D previews, portrait rendering, seeking and cleanup passed on both editor entry points. |
| Saved-layout context-menu check | A recoloured real-library video retained its Gold settings when added through the playlist dialog. |

The colour browser check verified named and custom hues, zero-strength parity,
donor release after freezing, palette/look/playlist save and reload, independent
timed edits, undo/redo, scheduled playback, all six supported layouts, black
space with zoom/dust, VFX plus a 3D logo, resident-engine SSE transfer, and
private edits remaining private. Still review, composition and clean-output
samples matched; a decoded frame from the real 1920×1080 recording differed
from the unencoded Gold sample by one level per RGB channel. Simulated WebGL
context loss used the software path within two channel levels and recovered.
Desktop/iPad/phone viewport checks used Chrome, not physical iPad hardware.

The older standalone `test_server.py` harness was also run on temporary media:
42/48 checks passed. Its six failures search for retired refresh/loop labels
and literal clone-rendering code. The same strings are absent in the unchanged
Git HEAD, confirming these are existing stale assertions. Its working endpoint,
delete-fixture, SSE and conversion checks passed. It is excluded from the
self-contained pytest command above because it expects a separately running
server on port 8009.

The backend was reloaded without launching a browser. The personal Brave
profile was not accessed. Animated donor palettes, moving colour fields,
crossfades between colour cues and device performance benchmarks remain outside
this delivery.

## Animated donor palette delivery

Added on 23 November 2026. Donor ranges now produce a stable summary or an
embedded animated palette track. Analysis is cancellable and samples at most
121 frames across 120 seconds. Colour identities are matched before OKLab
smoothing; the resulting samples are saved, so no donor decoding or prior
playback history is required during a show.

The GPU interpolates two small ramp textures in linear RGB. The subject frame
is recoloured once per animation frame and shared across tiles, VFX and
recording. The software fallback performs the same interpolation. An
independent clock follows manual transport or clip-local playlist time and is
transferred to output through the existing state channel.

- The self-contained Python suite passed **131 tests and 71 subtests**.
- The JavaScript suites passed **66 tests**, covering schema/clock validation,
  arbitrary seeks, offsets, rates, held endings, stable colour identities,
  baked smoothing, optional loop-join blending and Show Builder preservation.
- `check_animated_colours.py` passed stable range extraction, cancellation,
  source removal after saving, repeatable playlist seeks with virtual In and
  2× subject speed, pause/restart, resident-engine transfer and reconnecting
  output, actual recorded frames and simulated GPU context loss/recovery.
- The animated browser check also measured at most one colour draw for an
  eight-panel frame. This checks render sharing, not a device frame-rate target.
- The original static-colour browser check and the existing Show Builder
  rehearsal passed after the clock integration.

All browser checks used disposable Chrome profiles, synthetic test media or
read-only source media, and temporary metadata. No personal Brave profile was
accessed. Colour-cue crossfades, moving colour fields and physical-device
performance benchmarks remain future work.

## Thumbnail donors and moving colour glass

Added on 23 November 2026. The shared donor chooser now shows library thumbnails
instead of filename options, with selected state, tag/name search, keyboard
navigation and focus restoration. Desktop/tablet/phone modal bounds were checked
in isolated Chrome. [The captured chooser](donor-thumbnails.png) uses read-only
local media with temporary metadata.

Moving colour glass uses actual donor video frames and transfers corresponding
pixel chroma while preserving source OKLab lightness. Independent donor zoom,
position, rotation, colour intensity and softness are saved with the look.
Software and GPU paths agree within three RGB channel levels on test pixels.

- `check_colour_glass.py` verified a red/blue donor that swaps sides over a
  same-lightness source. Opposite source positions received distinct colours
  and swapped with the donor. Source vertical lightness detail remained intact.
- Repeated arbitrary seeks produced matching pixels; donor framing, saved video
  looks, clip-local playlist review, clean output and actual recorded frames
  retained the spatial pattern. Recorded comparisons allowed eight RGB channel
  levels for encoding differences.
- A missing live donor produced a visible status and neutral greyscale source;
  disabling the effect unloaded its decoder and restored original pixels.
- `check_animated_colours.py` and `check_colour_palettes.py` passed after the
  thumbnail conversion. Saved sampled tracks still work with their donor absent.
- `check_show_builder.py` passed existing draft, playback, editing, storage and
  responsive workflows. Pure models verify live donor identity/timing/framing
  through generation and media replacement.
- The JavaScript suites passed **69 tests**. The self-contained Python suite
  passed **132 tests and 71 subtests**, including JS/server schema parity and
  malformed live-field rejection. The HTTP tests need local server permission.

All browser tests used disposable headless Google Chrome profiles. The personal
Brave profile was not accessed. Physical iPad compatibility/performance, HDR,
colour-cue crossfades and worst-case combined decoder loads remain unverified.
Live colour glass requires its donor file; it cannot use an embedded palette
as a substitute for the original spatial colour pattern.
