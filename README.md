# Club Visuals

A browser-based tool for downloading Instagram videos and playing them back as multi-screen DJ visuals with mirror/kaleidoscope effects.

## Current illustrated user guide

- [Open the detailed HTML handbook](docs/user-guide/index.html) locally in a browser.
- [Download the printable PDF](output/pdf/club-visuals-user-guide.pdf).
- [Read all chapters on one page](docs/user-guide/complete.html).

The 20 November 2026 edition covers the redesigned interface, full playlist
composition playback, timed section editing, cue ranges, layered effects and
logo motion, Show Builder, live inputs, capture and Mac/iPad operation. Its
23 screenshots were captured with [Docshots](docs/user-guide/README.md#regenerate-screenshots-with-docshots)
using isolated app data. Capture instructions are in the
[guide-maintenance notes](docs/user-guide/README.md).

## Current interface and development

The complete current interface opens at **http://localhost:8008/**. Start it with
`./start.sh` or `python3 server.py`; Show Builder and all current routes are included.
Old `/redesign` bookmarks redirect to `/`, retaining query parameters and workspace
fragments. The classic editor is available at `/classic` with the same shared data.

`main` is the production/default GitHub branch. Create short-lived feature branches
from it and merge changes through pull requests. The earlier `feature/ui-v2` Studio
trial is superseded; see [release and rollback notes](docs/releases/2.0.0.md).

## Documentation for the UI redesign

The current, source-checked references are:

- [Product reference](docs/product-reference.md): complete features, operating workflows, iPad control and current limitations.
- [UI redesign reference](docs/ui-redesign-reference.md): screen inventory, action scopes, state diagrams, control ranges and acceptance checklist.
- [Technical reference](docs/technical-reference.md): architecture, APIs, data formats, persistence, backup and tests.
- [Documentation index](docs/README.md): reading order and the status of older guides/screenshots.

### Finding downloads and output controls

In **Library**, click **Download from Instagram** to reveal the URL field and
Instagram browser connection controls. Settings also links to this panel.
The **Private preview** section sits at the top right. Its arrow opens Mac/iPad
actions over the workspace; click outside or press Escape to close them.
Connection and handover status remain reachable there. The workspace heading,
compact search, order, reload and tag controls share the library row beneath the
viewer (or in the playlist’s library column). The Classic interface button is
removed; the compatibility URL remains available.

Use **3D Text** for reflective lettering. Image smear, Prism fracture and
Mirror sculpture are retained for existing saved cues, but are no longer
suggested for new effects, automatic performances or keyboard scene shortcuts.
Vertical text stacks upright letters, including Instagram handles.

## Features

- **Download** Instagram reels and posts via URL
- **Video library** with thumbnail previews and saved drag-and-drop ordering
- **Tiled compositions** — Single, Dual, 3x, 4x, 6x and 8x layouts in one output
- **iPad remote control** — private preparation preview, deliberate Mac playout, sticky live controls, ownership/handover and confirmation-free native Mac fullscreen
- **Shared classification** — theme/colour/type tags, searchable filters, video review, vocabulary usage counts, bulk corrections and Undo
- **32 mirror presets** — horizontal and vertical flip combinations across all screens, controlled by a slider and quick-access preset buttons
- **Playlist / DJ mode** — build cue lists where each entry specifies a video, view mode, mirror preset, and duration (loop count or seconds). Playlists auto-advance and are saved as JSON for reuse across sessions
- **Control hints and zoom out** — hover or focus controls for help; zoom from 0.25× to 4× in single or tiled views, with dust-faded edges over black below 1×
- **Per-video layout presets** — save multiple named combinations of layout, playback method, panel orientation, zoom and X/Y position for each video, then use them in playlists
- **Clean fullscreen output** — separate Mac output and private preview fullscreen
- **Seamless looping** — near-invisible loop points
- **Efficient rendering** — Canvas tiles share a single decoded video source
- **HD 3D text/logo materials** — rounded bevels, three typefaces, nine finishes and live-video chrome/mirror reflections
- **Live VFX** — ripple, video ribbons, kaleidoscope, 3D text, and a rotatable 3D Version1 logo, driven by a venue microphone or USB audio input
- **Auto Perform** — listens to a microphone/USB feed and automatically changes videos, layouts, transitions, and VFX on detected beats and musical sections
- **Instagram background clips** — position a 4:5, 9:16, or square crop box over the player, choose a source timecode and length, and save a silent MP4 for Instagram Video Studio

## Requirements

- Python 3.10+
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — `brew install yt-dlp`
- [ffmpeg](https://ffmpeg.org/) — `brew install ffmpeg` (for thumbnails, compatible previews and MP4/loop conversion)
- A Chromium-based browser (Brave, Chrome, Edge) with an active Instagram login — used for cookie-based authentication

## Setup

```bash
git clone https://github.com/apj72/club_visuals.git
cd club_visuals
```

The core server uses the Python standard library. Optional offline mask
preparation in [Cutout Studio](docs/video-cutouts.md) also needs Pillow:
`python3 -m pip install -r requirements-cutouts.txt` using the Python environment
that runs the server. Automatic dancer selection additionally uses the optional
Apple Silicon MLX worker in a separate Python 3.14 environment; see the Cutout
Studio guide and `requirements-cutout-mlx.txt`.

## Usage

### Start the server

```bash
./start.sh
```

This starts the server at `http://localhost:8008` and opens it in your browser. Use the connection panel to refresh Instagram cookies before the first authenticated download.

### Stop the server

```bash
./stop.sh
```

### iPad preview and Mac playout

Connect the Mac and iPad to the same local network and start the server on the
Mac. **Open output screen** and **Mac fullscreen** on the iPad open a dedicated
Brave/Chrome/Edge window on the Mac. Sending a look or playlist also opens it
automatically if no playout engine is connected. Its engine runs playlists and
audio analysis. A normal `http://localhost:8008/output` page still works as an
output; keep only one playout engine open during a performance.

On the iPad, open `http://<Mac-local-IP>:8008` in Safari. The main editor is now
a **private preview**, on both iPad and Mac: choosing videos, auditioning
transitions, changing layouts and adjusting effects does not affect playout.
Use **Send to Mac** to play the current preview from its current position,
including layout, speed, zoom, pan, FX and VFX. Further edits stay private;
send again when ready. **Preview fullscreen** affects the controller only.

An iPad connection automatically takes remote control. The Mac editor is
greyed out and shows **Being remote controlled by iPad**, with **Return control
to Mac** and **Open output screen** buttons. Returning control immediately
unlocks the Mac and blocks further iPad playout commands until you explicitly
tap **Take remote control** on the iPad. Private iPad preview editing remains
available. If the iPad disconnects or stops sending its heartbeat, the Mac
unlocks after eight seconds; existing playout continues. **Open output screen**
opens or brings forward the dedicated output window without changing its
fullscreen state, and remains available on the locked Mac.

iPad/Safari previews use cached H.264/AAC copies, including clips whose MP4
files contain VP9. A progress message appears while the Mac prepares a clip
for the first time. Copies use a maximum 1280-pixel edge and 30 fps; the Mac
output uses the original video. All media routes support Safari's byte-range
requests. Preview starts muted and inline; tap Play if iPadOS blocks autoplay.

**Play this playlist on Mac** sends a copy of the currently edited playlist,
including unsaved entries and its loop setting. Its **Play** button in the
editor remains a private audition. Live playlists keep running when the iPad
locks or disconnects. **Next on Mac** advances the live playlist and **Stop
Mac** stops live playback and Auto Perform. Connection status and command
confirmations appear above the editor. Keep the Mac awake during playout.

**Mac fullscreen** controls the dedicated Mac browser window directly, so
entering and exiting fullscreen needs no Mac-side confirmation. It uses a
separate browser profile in `.runtime/playout-browser` and a loopback-only
DevTools socket; it never attaches to or restarts your personal browser.
The button confirms the window's actual fullscreen state. You can move the
dedicated window to a projector before the performance. The normal browser
page's local Enter fullscreen button is independent of this window control.

For audio, open **Mac audio setup** on the Mac output. Select the microphone or
USB input there and start Auto Perform once locally to grant microphone
permission and activate audio. Stop it if only preparing, then close setup;
the engine keeps running. The iPad's **Sound to Visuals · Mac audio** controls
start/stop Auto Perform, select Mac audio inputs, choose style/change interval,
hold video, lock layout, queue the next beat, tap tempo and resync. Starting
Auto Perform remotely also copies the editor's playlist pool, enabled text
entries and video curation. BPM, section and input status come from the Mac.
The iPad does not need microphone access. Preview FX/VFX audio-connect controls
still belong to the preview device; use Mac Auto Perform for venue audio.

After updating an already running installation, run `./stop.sh` then
`./start.sh` and reload both devices. If the iPad cannot connect, check the
Mac's incoming Python firewall permission and avoid Wi-Fi client isolation.

Run `python3 -m unittest test_remote_control.py test_media_preview.py` for remote
routing, engine ownership, offline handling, reconnect state, Safari ranges,
and a real VP9-to-H.264 conversion check.

### Download a video

Paste an Instagram reel/post URL into the input field and click **Download**. Progress streams in real-time.

### Browse by theme, colour and visual type

The Library includes search, Theme, Colour and Visual type filters. Combine
filters to find a group such as psychedelic portraits in purple, or geometric
3D animations. **Arrange by** groups the list by theme, colour, visual type,
name or file modification date. **Newest first** is the default, and the chosen
order is remembered in this browser and used throughout the video library and
video pickers. **Clear filters** keeps that order; choose **My order** to use your
saved drag-and-drop order. **Reload library** rescans the configured video folder
for manually added MP4s without reloading the page. Filtered videos can still be dragged to a playlist;
the auto-playlist selector also uses the currently visible results.

The initial 167 clips have draft visual labels from thumbnail review, with
colours measured at 15%, 50% and 85% of each clip. These are suggestions rather
than a frame-by-frame description. Use **Edit tags** on any clip to correct
labels, add your own tags or notes, and mark them Reviewed. Tags are shared
between Mac and iPad and saved separately in `library_catalog.json`. Refresh
the Library on another device to see edits. Source files and saved playlists
keep their existing names and paths. New downloads start as **Untagged**.

Use **Manage classification tags** for a wide review workspace. **Videos &
review** shows each clip's tags and a separate video-review editor: remove
chips with ×, pick existing labels, enter custom labels, mark Reviewed and
use Save & next video. **All tags & usage** lists assignment counts and the
clips using each tag. Rename a tag, merge it into an existing label or remove
it across matching library videos. Selected clips can also receive/remove a
tag or change review status in bulk. These operations preserve other metadata
and offer **Undo last tag change** during the current server session.

New review edits use catalogue revisions to avoid overwriting changes made on
another screen. If an edit conflicts, reload its saved tags before retrying.
Classification data stays in the local, gitignored catalogue; it is not a
background AI classification service or an automatic feature of new downloads.

### Playback

1. Click any video in the **Library** to load it
2. Use the controls:
   - **Play / Pause** — toggle playback
   - **Playback** — Once, forward Loop or Bounce
   - **Speed − / +** — 0.25× to 2× playback in 0.25× steps
   - **Mute** — toggle audio
   - **Layout** — Single, Dual, 3x, 4x or 8x
   - **Slider + preset buttons** — select mirror configuration (different presets shown for Dual vs 8x)
   - **Reset controls** — return to Single layout, preset 1, No Loop, 1× speed, 1× zoom, and centred X/Y pan
   - **Preview fullscreen** — fills this editor's screen; controls auto-hide after 1.5s
   - **Mac fullscreen** — controls the dedicated live output window

The main editor implements Bounce. The current clean-output playback handler
maps Bounce to forward looping, so this mode does not yet have full preview/
output parity. Recording captures its initiating editor; there is no dedicated
remote Record Mac action.

### Live VFX

While a video or playlist is playing, click **VFX** in the main player to open its dedicated pop-out controller. Turn VFX on, choose a scene, and adjust Intensity and Feedback. The effect applies to the current layout in the main fullscreen player, clean output window, and recordings. Keys 1–5 select ripple, ribbons, kaleidoscope, 3D logo/text or camera motion; Space fires a ripple pulse while the controller has focus. To react to the DJ's music, select a venue microphone or USB audio input and click **Connect**. The input is analysed but not played through the app. The video soundtrack is not used for VFX. The **FX** button opens the separate colour and trails controller.

### Auto Perform: sound to visuals

Choose a Mac microphone or USB audio input in **Sound to Visuals · Mac audio** and press **Mac Auto Perform**. On first use, grant microphone permission and activate audio in **Mac audio setup** on the output. The Mac engine mutes the video's soundtrack while it analyses the external feed, estimates beat/energy and changes videos, layouts, transitions and VFX. The BPM display includes confidence; several regular beats are needed to settle. Quiet passages hold the current look. The clean output follows the engine's choices. **Stop Auto** leaves the current video on screen and restores its previous mute setting. Recording still belongs to the editor where Record was pressed.

Use **Style** and **Change every** to tune the performance. **Videos** can use the full library or the currently loaded playlist as a pool. **Curate videos** lets you exclude clips and mark them Calm, Medium, or Peak; those preferences are stored in this browser. **Hold video** and **Lock layout** prevent those automatic changes. **Next on beat** queues a video change, **Tap tempo** supplies a tempo estimate, and **Resync** resets the beat count. The **Performance decisions** list shows the latest choices. A USB/virtual line input is preferable to an open microphone in a loud venue. Live analysis reacts to an unexpected drop after it arrives; it cannot predict unheard music. [Implementation and research plan](docs/sound-to-visuals-plan.md).

Open **3D text for Auto Perform** to manage named text lists. The starter **Version1 regulars** list contains `@tonyt.dj`, `@smilejack`, `@moss_b`, and `version1djs.com`. Add event names, Instagram IDs, or short web URLs; edit or remove entries, untick any you want to exclude, and use **Show now** to preview one immediately. **Save as new** copies the current list under a new name, while **Rename** and **Delete list** manage saved lists. Edits save automatically, and the last selected list loads when this browser opens Club Visuals again. An existing custom text pool is kept as **My text** during the upgrade, with missing regular entries added. Auto Perform rotates through enabled entries in the active list when it selects the 3D text scene, avoiding the previous entry when it can. With Original colours, Instagram IDs have a red @ and white handle and event names/URLs are white; other selected 3D finishes determine their material appearance. If no entries are enabled, Auto Perform can still show the Version1 logo.

**Legacy saved effects:** Mirror sculpture, Image smear and Prism fracture still
play in existing saved cues. Their controls appear only when editing an existing
legacy effect. For new reflective lettering, use **3D Text**; vertical orientation
stacks upright letters and retains the red @ in Original colours.

Click **3D Logo** for the Version1 object or **3D Text** for editable text or an Instagram ID. Click the active button again to turn it off and close the controller. Text starts as `@tonyt.dj` in Modern sans; choose Bungee for the original block style or Editorial serif for a different look. Adjust position, size, depth and X/Y/Z rotation, or choose an auto rotation axis and its start/end angles. Auto rotate at zero holds the manual angle. The selected logo or text also becomes the shape used by Mirror 3D.

The 3D surface uses a high-resolution signed-distance outline with smoothly rounded bevels. **Surface finish** offers Polished chrome, Liquid mirror, Brushed silver, Gold, Rose gold, Black chrome, Pearl ceramic, Iridescent metal and Original colours. Original colours retains the red @ and white handle. **Bevel** rounds the edges, **Roughness** varies the polish, **Video reflection** controls reflected light, **Video environment wrap** spreads the playing frame around the object, and **Material brightness** adjusts exposure. Chrome and mirror respond to the live video as the object rotates, with softer reflections on rougher surfaces. This is a projected video environment, rather than a reconstructed 3D scene or reflections of objects hidden from the camera.

**High definition** is the default render quality, with two samples per pixel on the object. **Ultra** uses four for smoother edges; **Balanced** reduces GPU work. Rendering follows the preview/output resolution up to the existing display and GPU limits. All finishes appear in the private preview, clean output and recordings, and **Add current view** copies the finish, typeface and material settings into the playlist's effect cue. Scripted 3D cues expose those same settings. Reload both the controller and Mac output after updating the renderer.

Run `node test_vfx_surface.js` for signed-distance geometry, letter counters, rotation and legacy-setting checks.

### Chrome reflections on black and object choreography

The 3D logo can now overlay **Camera motion extraction**, **Kaleidoscope tunnel**
and the other video effects. VFX has separate video-effect and logo switches, an
independent reflection-video picker, **Pulsing snake** letter motion and a
**Fly along** viewpoint. See the [layering and animation guide](docs/vfx-layering.md).

For live camera input, open **Prepare → Colour, VFX & 3D text → Camera motion…**
and **Connect camera**. Movement can reveal the playing video on black, add a
glow, or bend the image. Delay, sensitivity, noise rejection, fading trails and
mirroring are adjustable. See the [camera motion guide](docs/camera-motion.md)
for Mac output, recording and camera connection details.

In **Prepare → Colour, VFX & 3D text**, choose **Chrome on black** to show the
Version1 logo reflecting the playing video against a black backdrop. The video
continues feeding the material. Captions are hidden in this mode, including in
recordings. **3D Logo** returns to the ordinary logo over the video; the controller's
**Backdrop** choice works for 3D text too.

In the VFX controller, choose a **Quick look**: Chrome on black, Bouncing logo,
Orbit + tumble, Breathing chrome, or Hidden video sweep. **Automate object and hidden
video** enables the authored cycle. Choose a path, cycle duration and X/Y travel;
zoom minimum/maximum animate the size, and X/Y/Z turns run together in degrees per
cycle. Full 360° turns join smoothly. **Keep the whole object inside the screen**
adapts its centre and size to the screen aspect. Turn it off to let a path exit.

**Custom waypoints** supports dragging the numbered dots and editing each point's
time percentage, X/Y, size and three rotation angles. Waypoint travel can use even
speed or easing. Match first/last poses for a closed loop, or disable **Repeat cycle**
to hold the final pose. **Play logo motion / Pause logo motion**, beside the video
transport and in VFX, controls both authored animation and the older Auto rotate
oscillation independently of video playback. Motion starts paused. **Restart cycle**
starts from the beginning. Enabled automation
replaces the older single-axis Auto rotate control; disable it to use that control.

The controller's **Turn VFX off** stops the active effect without selecting another
scene. Each editor has its own controller; reopen it after refreshing the editor.
**Preview fullscreen** fills the screen with the private preview and restores its
original position on exit. If native fullscreen is unavailable, it fills the
browser window; press Escape to leave.

Under **Hidden video movement**, choose a left-to-right pass, reverse pass or
back-and-forth sweep. Video size and travel control how the finite reflection source
enters and leaves the environment. This changes the reflections while the logo can
remain stationary. The background stays black throughout.

**Orientation** offers Horizontal, Vertical top → bottom and Vertical bottom →
top. The letters and numbered chip stay upright in either vertical direction.
This is the wordmark's base orientation, so it stays vertical while the
independent rotation and choreography controls continue to work. The complete
logo is fitted when Keep inside is enabled.

To make a reusable video, press **Record a 9:16 logo video…** in VFX. Capture opens
with **Logo render · 9:16 · 1080 × 1920**. Choose the length and press **Capture MP4**.
The portrait preview and recording use the full output frame on black. Landscape
1920×1080 and square 1080×1080 logo-render formats are also available. **Start logo
motion from the beginning** resets the recorded cycle without changing the live
look's clock. The source video loops for the render; its start time can be adjusted.

Logo renders are silent H.264 MP4s at 30 fps, saved as `logo_render_…` in the
configured source-video folder and automatically added to the library. They can
be selected, tagged, looped and used in playlists like other videos. They use a
higher-quality encode for reuse. Social-capture formats keep their separate clip
folder and crop workflow. [Portrait recording example](ui-redesign/screenshots/logo-portrait-render.mp4).

To keep a look, open **Playlists → Add current view**, then save the playlist. Its
scripted logo/text cue includes backdrop and choreography. The cue editor exposes
the same controls, and Show Builder effect windows can author or capture them as
reusable bricks. Timeline scrubbing holds the exact authored pose; playback, Mac
takes, clean output and recordings use the same animation clock and settings.

[Demos: reflections only](ui-redesign/screenshots/chrome-reflections-only.mp4) ·
[Logo choreography](ui-redesign/screenshots/chrome-logo-choreography.mp4) ·
[Hidden video sweep](ui-redesign/screenshots/chrome-hidden-video-sweep.mp4).
These examples use a generated moving light source.

Restart the local server and refresh the editor, VFX controller and output after
installing this update. `node --test test_logo_motion.cjs` checks authored paths,
axes, timing and fitting; `python3 ui-redesign/check_chrome_motion.py` runs real GPU
and workflow checks. Add `--demo` to render the three example videos in its temporary
directory.

### Virtual cue ranges

In the redesigned **Prepare** workspace, open **Cue ranges** under **Edit this look**
(on iPad, open **Edit controls** first). Scrub the source video and use **Set In here**
and **Set Out here**, or enter source times in seconds. **Use range** starts at In;
**Preview loop** repeats In → Out. Leave Out blank to use the natural video end.
**No loop** stops at Out, and Play restarts at In. **Full video** clears the active
range without deleting saved ranges.

Give the section a name and choose **Save new range**. A video can have several
named ranges; select one to reuse it, or use **Update selected**, **Delete selected**
and **Reload saved ranges**. Saved ranges are shared by the Mac and iPad. They are
metadata only: the original video is never trimmed or overwritten.

**Add range to playlist…**, **Add current view**, and saved layouts retain a copy
of the active In/Out times. The playlist inspector offers **Cue range** plus editable
source In/Out fields. A loop-count clip measures the selected section, accounting
for speed; a seconds-based clip keeps its requested slot duration. Timeline seeks
and Mac output use the same range. Generated Show Builder clips have a **Source
cue range** choice in their review inspector; Apply changes and save the edition.
Changing or deleting a saved range does not alter existing playlist clips.
Replacing a generated clip's source video clears its previous source-specific range.

Restart the local server after updating these backend routes, then refresh the
editor and output windows. `python3 ui-redesign/check_video_cues.py` runs the
isolated browser rehearsal with generated temporary media.

### Save a video layout

Select a video from the Library, then set its layout, Playback mode, speed (0.25×–2× in 0.25× steps), panel orientation, zoom and X/Y position in the player. Saved layouts also retain the active cue range. The suggested name in **Saved layouts for this video** updates as you change settings; edit it if you like, then click **Save layout**. You can save several layouts for the same video, load any of them to preview it, or delete one. In the Playlist tab, select that video and choose one of its saved layouts from the **Saved layout** dropdown before adding an entry. The entry stores a copy of the values, so later changes to the saved layout do not change existing playlists.

Right-click a saved layout (or click its **⋯** button) and choose **Add to playlist…**. You can also select a video in the Library sidebar and click its **+ Playlist** button, or right-click any Library video. Select an existing playlist or create a new one, set the duration and transition, and click **Add to playlist**. The entry is saved immediately. A Library video uses its current player layout when selected, or a Single layout when it is not selected.

### Playlist / DJ mode

1. Switch to the **Playlist** tab in the right panel
2. Click **New** to create a playlist, give it a name
3. Add entries — each entry specifies:
   - **Video** — select from library (with thumbnail preview)
   - **View mode** — Single, Dual, 3x, 4x, or 8x
   - **Preset** — mirror configuration (P1–P32)
   - **Duration** — number of loops or seconds
   - **Transition in** — choose from 50 GPU effects or eleven classic effects, set a duration from 0.15 to 10 seconds, and choose an Even, Build, Hit, or Ease speed curve
4. Drag the visual transition icons into the slots between video cards. Click a slot to adjust its type, duration, or speed curve. Use **Audition** above the icons to preview the selected effect with library videos, or **▶ Preview** on a slot to audition its two adjacent videos. The audition window lets you choose clips, change the effect, duration, speed curve, and available effect parameters, then replay; **Use in slot** saves those settings to that playlist entry. It does not interrupt the main player or clean output. Click **✦ Script effects** on a video to schedule VFX scenes, mirror, 3D logo, 3D text, and Off cues with effect settings. **✦ Auto-script effects** adds varied cues to videos that have none. Drag video cards to reorder them, or use × to remove one.
5. Click **Save** to persist the playlist (survives page reloads)
6. Click **Play** to start — the indicator bar shows current entry and progress
7. The **Play** button becomes **Stop** while the playlist runs; click it to stop playback and pause the video. Use **Next** on the player to skip ahead.

The same video can appear multiple times with different treatments, e.g.:
- Dual mode, preset 5, for 10 loops
- 8x mode, preset 22, for 30 seconds
- 8x mode, preset 7, for 5 loops

Use **Transition** beside Playback to choose the effect, duration (0.15–10 seconds), and speed curve when selecting a video manually. **Tune** opens the audition window for effect-specific controls and saves them for manual playback. Playlist entries have their own incoming transitions, including when you press **Next**. The 50 catalogue effects use WebGL2; if it is unavailable they play as Cross Dissolve and the audition reports why. Pixel Scatter holds the incoming clip on its first frame until the blocks have cleared. Transitions appear in fullscreen, clean output, and recordings. **Reduce flashes in transitions** is enabled by default in Settings and applies to previews and playback. Strobe Cut becomes a smooth reveal in this mode; White Flash is attenuated. Datamosh, fluid, smoke, particle, and similar effects are visual shader simulations rather than codec edits or physical simulations.

The [transition roadmap](docs/transition-roadmap.md) lists all 50 effects and the separate automation work still planned.

Run `node test_transition_engine.js` to check the catalogue, parameter validation, saved-setting round trips, and the global flash preference. The WebGL2 effects were also visually checked with real clips and swept across all 50 definitions using mixed-size source frames.

The timeline shows a thumbnail, layout, and configured run time beside every video, plus an estimated playlist total. A loop-based run time accounts for source length, loop count, playback speed, and Bounce playback. Seconds-based entries show their specified slot length.

In the Playlist tab, use **+ Add current view** to insert the video currently shown in the player, including its layout, playback settings, and active VFX, at the playhead. Clips are inserted at the nearest clip boundary because playlist entries are whole videos. The new clip opens in the timeline inspector; adjust its duration or incoming transition there, then **Save** the playlist. Use **Preview frame** to choose this screen, 16:9, 16:10 projector, 3:2 laptop, or another frame ratio. The chosen ratio is remembered in this browser. A single video is fitted inside the frame with its original proportions, so any extra space appears as black bars.

### Capture an Instagram background clip

1. Load a video from the Library and set its layout, mirror preset, zoom, and effects.
2. Click **Instagram clip** under the player. Choose **Feed 4:5**, **Story 9:16**, or **Square 1:1**.
3. Drag the green box over the area to keep. Drag its bottom-right handle to resize it while preserving the selected aspect ratio.
4. Enter a start timecode (`mm:ss.sss`) and a length in seconds. **Use current time** copies the current playback position. If the clip runs beyond the source file, select **Playback → Loop** or **Bounce** first.
5. To join the end smoothly to the start, choose a **Loop transition** (Crossfade, Dissolve, Wipe, Slide, Pixelate, or Circle open) and its duration. Half the transition appears at the end of the file and half at the beginning, so it continues across repeat playback. The selected timecode starts the source footage; with a transition, the exported file opens midway through the blend. **None** keeps the original capture behaviour.
6. Click **Capture MP4**. The finished loop keeps the requested length (rounded to the nearest 30 fps frame). A transition records one extra transition length for overlapping footage; allow room for this after the source timecode, or enable Loop/Bounce. Transition lengths are 0.1–10 seconds, rounded to an even number of frames, and cannot exceed half the finished length. The result includes forward and reverse frames in Bounce mode. It is a silent H.264 MP4 in the selected clip folder; use **Download clip** to save a copy elsewhere. To reuse a social capture, choose it under **Reuse a saved capture** and click **Add to library**. This keeps the original export and adds a `capture_…` copy to the library. Newly finished captures are selected automatically; **Refresh saved captures** finds earlier exports. Stopping early creates a shorter loop if enough footage exists for the transition; otherwise the capture reports that it was stopped too early.

Set the clip folder in **Settings → Instagram clip folder**. Browse to a folder and click **Use this folder**. Until you set one, clips use the regular download folder. **Use download folder** restores that behaviour.

In Instagram Video Studio, use **Add layers → Video** and choose the MP4. Select that layer, click **Fill canvas** in its Video properties, and place it below text and other foreground layers. Add your audio separately in the studio.

### CLI download

```bash
./ig-save.sh <instagram-url>
```

## Browser authentication

The connection panel exports cookies from Brave and caches them for up to seven days. Expired or failed authentication prompts a refresh. To use another Chromium browser for cookie export, change the `--cookies-from-browser` value in `server.py`; the dedicated playout browser is a separate choice.

## File structure

```
club_visuals/
├── server.py       # Python HTTP server (stdlib only)
├── index.html      # Main editor, playlists, timeline, capture and settings
├── remote_control.js / mac_output.py  # iPad ownership and native Mac playout
├── library_catalog.py / library_catalog.js / tag_manager.js  # Shared classification
├── vfx_engine.js / vfx.html / effects.html  # Graphics and controller windows
├── transition_engine.js  # Transition catalogue and rendering
├── auto_perform.js / auto_audio_worklet.js  # Audio performance engine
├── media_preview.py # Safari-compatible video cache
├── output.html     # Clean output and resident Mac engine
├── docs/           # Product, UI-redesign and technical references
├── ig-save.sh      # CLI download script
├── start.sh        # Start server + open browser
├── stop.sh         # Stop server
├── downloads/      # Saved videos (gitignored)
├── thumbnails/     # Cached thumbnails (gitignored)
├── playlists/      # Saved playlists as JSON (gitignored)
└── video_presets/  # Saved per-video layouts as JSON (gitignored)
```

## License

MIT

The bundled Version1 logo is a brand asset and is not covered by the MIT code license.
The bundled Bungee font is licensed under the SIL Open Font License 1.1; see [assets/Bungee-OFL.txt](assets/Bungee-OFL.txt).
