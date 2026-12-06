# Video colour palettes

Implemented 23 November 2026, including saved animated donor palettes and live
moving colour glass. Colour mapping changes the appearance of video
without editing the original file. It works alongside layout, mirror patterns,
zoom, VFX, camera motion and 3D logo/text layers.

![Working colour controls recolouring a dancer in gold](design/colour-transfer/working-feature.png)

## Recolour a video

1. Select a video in **Prepare**, then open **Colour palette** on the right.
2. Select a palette from the dropdown. There are 30 named palettes across
   colour families, metal tones and neutrals. **Choose any colour** opens a
   picker for any RGB shade.
3. Adjust **Colour strength**. At 100%, original hues are replaced by the
   palette. At 0%, the original colours pass through. **Use colour palette**
   turns the treatment off while retaining its settings.
4. Edit the swatches to build your own look. **+ Colour stop** adds another
   stop, up to eight; **Reverse** reverses the ramp. In **Tonal balance and stop
   positions**, change stop positions or remove interior stops. Endpoints stay
   at 0% and 100%.
5. Use **Protect black** to retain black at the dark end. Tonal balance below
   1 brightens the mapped tones; above 1 darkens them. Black/white points can
   expand a restricted source lightness range.

Dark parts of the source select colours from the left of the ramp; brighter
parts select colours farther right. This preserves movement and spatial detail.
Metal palettes are colour treatments: they retain existing highlights rather
than generating new metallic reflections.

Existing hue, saturation and other source adjustments happen before palette
mapping. Layout backgrounds remain black. Dust edges are applied afterwards,
and captions are not recoloured. An independently selected logo reflection
video keeps its own colour; reflections of the subject use its recoloured
picture. VFX and transitions can introduce additional colours.

## Borrow colours from another video

![Choose a donor visually from library thumbnails](design/colour-transfer/donor-thumbnails.png)

1. Open **Borrow colours from another video**.
2. Click **Choose donor video** to open a grid of library thumbnails. Choose by
   image, or search videos/tags. The grid follows the library order and marks
   the selected donor. Escape or **Close** keeps the existing selection.
   The donor preview is muted and paused, with its own frame slider.
3. Scrub to a colourful frame and click **Freeze this frame**.
4. The sampled colours become an editable ramp. The donor is released; your
   subject keeps its own playback and movement.

This copies dominant colours, rather than overlaying the donor's objects. A
nearly black frame is rejected; a frame with very few colours produces a tonal
ramp and a message. Try a different frame if the result needs more variety.

The saved look contains the actual colours, so the donor is not needed during
playback or recording.

### Use colours from a range

Set **Donor In** and **Donor Out**, then choose **Use range colours**. This
samples the selected range and makes one stable palette from its dominant
colours. It is useful when one frame does not represent the donor's overall
look. The range can be up to 120 seconds.

### Animate the colours

![Animated donor colours and timing controls](design/colour-transfer/animated-feature.png)

Choose **Animate range colours** to analyse the colours as they change through
the selected range. **Colour smoothing** makes changes gentler; set it before
analysis. The analyser samples approximately twice per second, with a maximum
of 121 saved samples. Longer ranges use wider sampling intervals. Progress is
shown while it works. **Cancel analysis**, changing the look, or closing the
editor keeps the previous look and discards unfinished results.

This is a sampled colour animation: very short flashes and exact cut timing
can differ from the donor video.

After analysis, **Animated palette timing** provides:

- **Donor offset**: choose where in the saved colour track to begin.
- **Colour speed**: run the colours faster or slower, independently of the
  subject video's playback speed.
- **Loop donor colours**: repeat the track, or turn off to hold the last colours.
- **Blend loop join**: blend the final sampled interval back to the first
  colours so the loop joins smoothly. This does not change a held ending.
- **Freeze current colours**: convert the current animated palette into an
  ordinary editable ramp. Animated swatches remain read-only until frozen.

The ramp and swatches show the changing colours. Save the video look or
playlist to keep the complete track. **Save palette** saves a static copy of
the colours at that moment; it does not replace the animated look.

Manual preview starts the colour clock at zero when a new track is applied or
a video is restarted. Play/pause controls the subject and colour clock together;
changing subject speed does not change colour speed. Subject loops can repeat
while the colour track continues on its own loop. Moving colour glass uses
these same clock rules.

In a playlist, colours follow **time into the clip**, including when the look
starts at a timed colour change. Scrubbing back to the same time restores the
same colours, regardless of the source video's speed or virtual In/Out. Offset
controls the donor's alignment. Colour smoothing is baked into the saved
samples, so review and recording do not depend on earlier playback history.

Animated tracks keep their samples inside the saved look rather than running
a second video decoder during playback. They remain usable if the donor file
is moved or removed.

### Moving colour glass: actual donor pixels

Choose a donor thumbnail, set **Donor In/Out**, then click **Use moving colour
glass**. The actual playing donor supplies colour at the corresponding position
of every source pixel. The source supplies lightness and detail: red on the
donor's left and blue on its right produces different colours on those sides
of the subject, and those colours move as the donor moves. This does not reduce
the donor to a few dominant palette colours.

In **Colour glass position and finish**, adjust:

- **Colour intensity**: zero gives greyscale; one transfers donor chroma;
  larger values strengthen it where the display gamut allows.
- **Donor zoom**, **X/Y position** and **rotation**: move the colour pattern
  independently of source framing. The donor fills the source by default.
  Areas outside a reduced/moved donor use neutral colour, leaving source detail
  in greyscale rather than adding a black rectangle.
- **Colour softness**: soften only the donor colour pattern; source detail
  stays sharp.

**Donor video timing** sets offset within In/Out, speed and loop/hold. Colour
glass strength blends original source colour back in. Tonal balance and
black/white points remain available. Bright or dark source areas can hold less
colour than midtones; the renderer reduces chroma to keep colours in gamut
while retaining the source's lightness.

Unlike sampled palettes, this mode **needs the donor video during playback**
and runs another silent decoder. Save the video look or playlist to retain the
donor reference and settings. The original donor is used without recursively
applying its saved effects. Missing donors show a status and leave a greyscale
source. Seeking and capture preparation wait for the matching donor frame.
The existing iPad-compatible preview preparation is used when needed; physical
iPad performance has not been measured.

To return to a ramp, choose a palette from the dropdown, freeze a donor frame,
or analyse range colours. Static palette saves are hidden in colour-glass mode;
save the complete video look or playlist instead.

## Save and reuse

**Save or reload reusable palettes** saves a named copy of the ramp. It becomes
available in the dropdown's **Saved palettes** group. Use a new name for each
variation. Reload picks up palettes saved on another screen. Concurrent saves
are checked to prevent one screen silently overwriting another.

**Saved layouts → Save layout** also saves the current colour settings with the
video's layout. **Add current view** carries them into the playlist. Saved
looks and shows contain copies: saving a new palette does not rewrite them.
Undo/redo buttons restore colour edits within the current editor.

## Edit playlist colour changes

The timeline has a separate **Colour palettes** row. Click one of its blocks
to preview that point and open **Colour palette section** in the inspector.
The section selector lists the initial state and any timed colour changes.

Move the playhead inside a clip and click **+ Colour change at playhead** to
create a new block. Edit its palette, strength or tone settings, move its start
time, or remove the change. Layout/orientation and VFX retain their own tracks.
The selected colour state continues until the next colour change or clip end.
Initial delivery uses instantaneous changes, without colour crossfades.

Save the playlist to keep your edits. Its play button plays the complete
composition from the playhead, including colour changes. Clips without saved
colour settings use their original appearance. Shortening a clip removes
colour changes beyond its new end.

Show Builder steps have their own colour section. Captured playlist bricks,
fresh generation and media-replacement editions preserve copied palettes and
timed colour changes. Generated-show review can edit the active colour state
or add a colour change at its playhead; Apply and Reset retain their existing
draft behaviour.

## Preview and recording

The shared source-colour stage feeds private preview, fullscreen, timeline
review, clean output, standard recording and social/portrait captures. Edits
remain private until the existing **Send to Mac** or playlist-send action.
Saving a reusable palette does not publish it to output.

If WebGL2 is unavailable or its context is lost, a software path keeps the
colour treatment available and reports its status. Software processing may be
slower. Initial colour support is SDR; this is not an HDR grading workflow.

## Storage

- Reusable ramps: `colour_palettes.json` in the application directory, with
  revisions and atomic writes. It is excluded from Git.
- Video looks: the existing `video_presets/` metadata, now with `colourGrade`.
- Playlists: each entry's `colourGrade` and independent `colourCues` snapshots.
- Show Builder: copied values in the existing `show_models.json` library and
  generated playlists.

Original media is unchanged. Recording creates a new video with the colour
treatment baked into its pixels. See the [design](design/colour-transfer/README.md)
for the later colour-crossfade proposal. Animated looks
embed a versioned `source.track` with sampled times and colours; donor range,
offset, speed, looping and smoothing settings are saved alongside it.
Moving colour glass saves `mode: "colour-field"`, `source.kind: "video-field"`,
the donor filename/range/timing and independent `field` positioning/finish values.
It retains a reference to the donor rather than embedding the donor media.

Selecting and tracking a dancer for foreground/background mixing is a separate
[planned offline cutout workflow](design/video-cutouts.md).
