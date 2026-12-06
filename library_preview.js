/* Independent library playback: never connects to the editor or Mac output. */
(() => {
  'use strict';

  async function reveal(filename, button, status) {
    button.disabled = true;
    status.textContent = 'Opening Finder on the Mac…';
    try {
      const response = await fetch('/api/library/reveal', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({filename}),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Could not open Finder.');
      status.textContent = 'Video selected in Finder on the Mac.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  function open(filename) {
    const url = '/library-preview?filename=' + encodeURIComponent(filename);
    // Open synchronously in the gesture so the browser permits a pop-out.
    const popup = window.open(url, '_blank', 'popup,width=960,height=720,resizable=yes,scrollbars=yes');
    const status = document.getElementById('libraryOrderStatus');
    if (popup) {
      popup.opener = null;
      popup.focus();
      if (status) status.textContent = '';
    } else if (status) {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Open video preview';
      status.replaceChildren('Pop-out blocked. Allow pop-ups for this site, or ', link, '.');
    }
  }

  window.LibraryPreview = {open, reveal};

  const player = document.getElementById('libraryPreviewVideo');
  if (!player) return;
  const filename = new URLSearchParams(location.search).get('filename') || '';
  const title = document.getElementById('libraryPreviewTitle');
  const path = document.getElementById('libraryPreviewPath');
  const status = document.getElementById('libraryPreviewStatus');
  const finder = document.getElementById('libraryPreviewFinder');
  const finderStatus = document.getElementById('libraryPreviewFinderStatus');
  let closed = false;
  let converting = false;
  let conversionAttempted = false;
  let retryTimer;
  title.textContent = filename || 'Video preview';
  document.title = (filename ? filename + ' · ' : '') + 'Library preview';
  finder.onclick = () => reveal(filename, finder, finderStatus);

  async function play(url) {
    if (closed) return;
    player.src = url;
    try {
      await player.play();
      status.textContent = 'Playing muted. Use the player controls to turn on sound.';
    } catch (error) {
      if (!converting && !player.error) status.textContent = 'Press Play to start the video.';
    }
  }

  async function compatiblePreview() {
    if (closed) return;
    try {
      const response = await fetch('/api/preview/' + encodeURIComponent(filename));
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Could not prepare this video.');
      if (closed) return;
      if (result.ready) {
        converting = false;
        await play(result.url);
      } else {
        status.textContent = 'Preparing a compatible preview…';
        retryTimer = setTimeout(compatiblePreview, 1000);
      }
    } catch (error) {
      status.textContent = error.message;
    }
  }

  player.addEventListener('error', () => {
    if (closed || converting) return;
    if (conversionAttempted) {
      status.textContent = 'This video could not be played. Open in Finder to check the source file.';
      return;
    }
    conversionAttempted = converting = true;
    status.textContent = 'Preparing a compatible preview…';
    compatiblePreview();
  });
  window.addEventListener('pagehide', () => {
    closed = true;
    clearTimeout(retryTimer);
    player.pause();
    player.removeAttribute('src');
    player.load();
  });

  (async () => {
    try {
      const response = await fetch('/api/library/video?filename=' + encodeURIComponent(filename), {cache: 'no-store'});
      const info = await response.json();
      if (!response.ok) throw new Error(info.error || 'Could not find this video.');
      if (closed) return;
      path.textContent = info.path;
      finder.disabled = !info.finder_available;
      finder.title = info.finder_available ? 'Select the original file in Finder on the Mac' : 'Requires a Mac server';
      player.poster = '/thumbnail/' + encodeURIComponent(filename);
      await play('/video/' + encodeURIComponent(filename));
    } catch (error) {
      status.textContent = error.message;
    }
  })();
})();
