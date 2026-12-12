(() => {
  const stage = document.querySelector('#stage');
  const movies = [...document.querySelectorAll('.movie')];
  const music = document.querySelector('#music');
  const overlay = document.querySelector('#overlay');
  const target = document.querySelector('#target');
  const panel = document.querySelector('#panel');
  const heading = document.querySelector('#heading');
  const message = document.querySelector('#message');
  const action = document.querySelector('#action');
  const coordinates = document.querySelector('#coordinates');
  const bufferedClips = new Map();
  const warmups = new WeakMap();
  const audioManager = new GameAudioManager();
  window.gameAudio = audioManager;
  const layered = new LayerPlayer(stage, (id, frame) => {
    if (Object.hasOwn(ROOMS, id)) enterRoom(id, frame);
    else showPanel('おしまい', 'つづきは制作中です', 'もう一度遊ぶ', () => enterRoom('room1'));
  }, audioManager);
  let sound;
  let soundTrack;
  let roomRevision = 0;
  let hold = null;
  let holdFrames = [];
  let room;
  let index = 0;
  let clip;
  let movie;
  let transition;
  let ready = false;
  let debug = new URLSearchParams(location.search).get('debug') === '1';
  let point = '';

  function showPanel(title, detail, label, onClick) {
    clearHold();
    heading.textContent = title;
    message.textContent = detail;
    message.hidden = !detail;
    action.textContent = label;
    action.onclick = event => {
      audioManager.unlock();
      onClick(event);
    };
    panel.hidden = false;
  }

  function clearHold() {
    for (const frame of holdFrames) cancelAnimationFrame(frame);
    holdFrames = [];
    hold?.remove();
    hold = null;
  }

  function keepFrame(frame) {
    if (!frame && layered.active) frame = layered.captureFrame();
    if (!frame && movie?.readyState >= 2) {
      frame = document.createElement('canvas');
      frame.width = REFERENCE.width;
      frame.height = REFERENCE.height;
      frame.getContext('2d').drawImage(movie, 0, 0, frame.width, frame.height);
    }
    if (!frame) return;
    clearHold();
    hold = frame;
    hold.id = 'stage-hold';
    hold.setAttribute('aria-hidden', 'true');
    stage.append(hold);
  }

  function revealRoom(revision) {
    if (!hold) return;
    const image = hold;
    holdFrames.push(requestAnimationFrame(() => {
      holdFrames.push(requestAnimationFrame(() => {
        if (roomRevision === revision && hold === image) clearHold();
      }));
    }));
  }

  function updateDebug() {
    stage.classList.toggle('debug', debug);
    coordinates.hidden = !debug || !clip;
    if (!clip) return;
    const hit = clip.hit?.join(', ');
    coordinates.textContent = [clip.id, hit && `範囲 [x, y, 幅, 高さ] = [${hit}]`, point]
      .filter(Boolean).join('\n');
  }

  function layoutOverlay() {
    if (!ready || !movie.videoWidth) return;
    const { width, height } = stage.getBoundingClientRect();
    const scale = Math.min(width / movie.videoWidth, height / movie.videoHeight);
    const imageWidth = movie.videoWidth * scale;
    const imageHeight = movie.videoHeight * scale;
    overlay.style.left = `${(width - imageWidth) / 2}px`;
    overlay.style.top = `${(height - imageHeight) / 2}px`;
    overlay.style.width = `${imageWidth}px`;
    overlay.style.height = `${imageHeight}px`;
  }

  function prepare(video, nextRoom, nextClip) {
    const path = nextRoom.directory + nextClip.file;
    const source = bufferedClips.get(path) ?? path;
    video.muted = true;
    video.loop = Boolean(nextClip.hit);
    const warmup = warmups.get(video);
    const primed = warmup?.source === source && video.getAttribute('src') === source && !video.error;
    warmup?.cancel();
    // 準備済みフレームをタップ時にseekし直すと、iPadで再デコード待ちになる。
    if (primed) return;
    if (video.getAttribute('src') !== source || video.error) {
      video.src = source;
    } else if (video.currentTime > 0) {
      video.currentTime = 0;
    }
  }

  function warmNext(video, nextRoom, nextClip) {
    prepare(video, nextRoom, nextClip);
    // 音声付き素材は先に再生せず、通常の先読みを利用する。
    if (nextRoom.videoSound) return;
    let frame;
    let timer;
    const warmup = {
      source: video.getAttribute('src'),
      cancel() {
        clearTimeout(timer);
        if (frame !== undefined) video.cancelVideoFrameCallback(frame);
        video.removeEventListener('playing', primed);
        if (warmups.get(video) === warmup) warmups.delete(video);
      },
    };
    function primed() {
      if (warmups.get(video) !== warmup) return;
      video.pause();
      clearTimeout(timer);
      video.removeEventListener('playing', primed);
      // レコードは次の切り替えまで残し、最初のフレームを保持する。
    }
    warmups.set(video, warmup);
    if ('requestVideoFrameCallback' in video) frame = video.requestVideoFrameCallback(primed);
    else video.addEventListener('playing', primed, { once: true });
    timer = setTimeout(() => {
      if (warmups.get(video) !== warmup) return;
      warmup.cancel();
      video.pause();
    }, 5000);
    video.play().catch(() => {
      if (warmups.get(video) === warmup) warmup.cancel();
    });
  }

  function playClip() {
    transition?.abort();
    transition = new AbortController();
    const { signal } = transition;
    clip = room.clips[index];
    ready = false;
    point = '';
    overlay.hidden = true;
    target.hidden = true;
    if (clip.hit) {
      const [x, y, width, height] = clip.hit;
      target.style.left = `${x / REFERENCE.width * 100}%`;
      target.style.top = `${y / REFERENCE.height * 100}%`;
      target.style.width = `${width / REFERENCE.width * 100}%`;
      target.style.height = `${height / REFERENCE.height * 100}%`;
      target.setAttribute('aria-label', clip.label);
    }
    const incoming = movies.find(video => video !== movie);
    prepare(incoming, room, clip);

    function reveal() {
      if (signal.aborted) return;
      sound?.detachVideo(movie);
      sound?.stopClip(soundTrack);
      movie?.pause();
      movie?.classList.remove('is-visible');
      movie = incoming;
      movie.classList.add('is-visible');
      sound?.attachVideo(movie, clip, room.directory + clip.file);
      const currentSoundTrack = { clip, clipId: clip.id };
      soundTrack = currentSoundTrack;
      const playCues = () => sound?.cues(currentSoundTrack, incoming.currentTime, cue => {
        stage.dispatchEvent(new CustomEvent('scene-sound-cue', { detail: { clipId: currentSoundTrack.clipId, ...cue } }));
      });
      playCues();
      if (clip.soundCues?.length) {
        if ('requestVideoFrameCallback' in incoming) {
          let cueFrame;
          const tick = () => {
            if (signal.aborted) return;
            playCues();
            cueFrame = incoming.requestVideoFrameCallback(tick);
          };
          cueFrame = incoming.requestVideoFrameCallback(tick);
          signal.addEventListener('abort', () => incoming.cancelVideoFrameCallback(cueFrame), { once: true });
        } else incoming.addEventListener('timeupdate', playCues, { signal });
      }
      panel.hidden = true;
      ready = true;
      layoutOverlay();
      overlay.hidden = false;
      target.hidden = !clip.hit;
      updateDebug();
      revealRoom(roomRevision);

      const following = room.clips[index + 1];
      const standby = movies.find(video => video !== movie);
      if (following) {
        warmNext(standby, room, following);
      } else if (Object.hasOwn(ROOMS, room.next) && ROOMS[room.next].engine !== 'layers') {
        const nextRoom = ROOMS[room.next];
        warmNext(standby, nextRoom, nextRoom.clips[0]);
      }
    }

    function playbackError() {
      if (signal.aborted) return;
      transition.abort();
      incoming.pause();
      ready = false;
      overlay.hidden = true;
      const path = room.directory + clip.file;
      const bufferedSource = bufferedClips.get(path);
      if (bufferedSource && incoming.getAttribute('src') === bufferedSource) {
        bufferedClips.delete(path);
        URL.revokeObjectURL(bufferedSource);
        playClip();
        return;
      }
      showPanel('動画を再生できません', clip.file, 'もう一度試す', playClip);
    }

    incoming.addEventListener('error', playbackError, { once: true, signal });
    if ('requestVideoFrameCallback' in incoming) {
      const frame = incoming.requestVideoFrameCallback(reveal);
      signal.addEventListener('abort', () => incoming.cancelVideoFrameCallback(frame), { once: true });
    } else {
      incoming.addEventListener('playing', reveal, { once: true, signal });
    }
    incoming.play().catch(playbackError);
  }

  function enterRoom(id, frame) {
    const revision = ++roomRevision;
    keepFrame(frame);
    layered.stop();
    sound?.stopScope();
    sound = null;
    soundTrack = null;
    transition?.abort();
    room = ROOMS[id];
    index = 0;
    music.pause();
    music.removeAttribute('src');
    music.load();
    action.disabled = false;
    if (room.engine === 'layers') {
      clip = null;
      ready = false;
      overlay.hidden = true;
      coordinates.hidden = true;
      panel.hidden = true;
      for (const video of movies) {
        warmups.get(video)?.cancel();
        video.classList.remove('is-visible');
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      movie = null;
      layered.start(id, {
        ready: () => revealRoom(revision),
        error: () => { if (roomRevision === revision) clearHold(); },
      });
    } else {
      sound = audioManager.createScope(room, path => bufferedClips.get(path) ?? path);
      const scope = sound;
      const videos = room.clips.filter(item => audioManager.videoSettings(room, item).enabled)
        .map(item => room.directory + item.file);
      const begin = () => {
        if (revision !== roomRevision) return;
        action.disabled = false;
        scope.startRoom();
        playClip();
      };
      if (scope.paths(videos).length) {
        action.disabled = true;
        heading.textContent = '電球くん';
        message.textContent = '音声を準備しています';
        message.hidden = false;
        panel.hidden = false;
        scope.prepare(videos).then(begin);
      } else begin();
    }
  }

  function advance() {
    index += 1;
    if (index < room.clips.length) {
      playClip();
      return;
    }
    if (Object.hasOwn(ROOMS, room.next)) {
      enterRoom(room.next);
      return;
    }
    transition.abort();
    clip = null;
    ready = false;
    overlay.hidden = true;
    for (const video of movies) {
      warmups.get(video)?.cancel();
      video.classList.remove('is-visible');
      video.removeAttribute('src');
      video.load();
    }
    movie = null;
    prepare(movies[0], ROOMS.room1, ROOMS.room1.clips[0]);
    music.pause();
    sound?.stopScope();
    sound = null;
    soundTrack = null;
    updateDebug();
    showPanel('おしまい', 'つづきは制作中です', 'もう一度遊ぶ', () => enterRoom('room1'));
    action.focus();
  }

  function inspectPoint(event) {
    if (!debug || !ready || overlay.hidden) return;
    const bounds = overlay.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    point = x >= 0 && x < 1 && y >= 0 && y < 1
      ? `x = ${Math.floor(x * REFERENCE.width)}, y = ${Math.floor(y * REFERENCE.height)}`
      : '動画の表示範囲外';
    updateDebug();
  }

  for (const video of movies) {
    video.addEventListener('ended', () => {
      if (ready && video === movie && !clip.hit && video.ended) {
        if (soundTrack) sound?.cues(soundTrack, video.duration, cue => {
          stage.dispatchEvent(new CustomEvent('scene-sound-cue', { detail: { clipId: soundTrack.clipId, ...cue } }));
        });
        advance();
      }
    });
  }
  target.addEventListener('click', () => {
    if (clip?.hit && ready && panel.hidden) advance();
  });
  stage.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') inspectPoint(event);
  });
  stage.addEventListener('pointerdown', inspectPoint);
  document.addEventListener('keydown', event => {
    if (event.key.toLowerCase() === 'd' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      debug = !debug;
      updateDebug();
    }
  });
  new ResizeObserver(layoutOverlay).observe(stage);
  const requestedRoom = new URLSearchParams(location.search).get('room');
  const firstRoomId = requestedRoom && Object.hasOwn(ROOMS, requestedRoom) ? requestedRoom : 'room1';
  showPanel('電球くん', '', 'START', () => enterRoom(firstRoomId));

  async function prepareStart() {
    const firstRoom = ROOMS[firstRoomId];
    if (firstRoom.engine === 'layers') return;
    if (location.protocol === 'https:' || location.protocol === 'http:') {
      action.disabled = true;
      message.hidden = false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      let loaded = 0;
      message.textContent = `動画を準備しています（0 / ${firstRoom.clips.length}）`;
      await Promise.allSettled(firstRoom.clips.map(async item => {
        const path = firstRoom.directory + item.file;
        const response = await fetch(path, { signal: controller.signal });
        if (!response.ok) throw new Error(path);
        const video = await response.blob();
        bufferedClips.set(path, URL.createObjectURL(video));
        loaded += 1;
        message.textContent = `動画を準備しています（${loaded} / ${firstRoom.clips.length}）`;
      }));
      clearTimeout(timer);
      message.hidden = true;
      action.disabled = false;
    }
    warmNext(movies[0], firstRoom, firstRoom.clips[0]);
  }

  prepareStart();
})();

