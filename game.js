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
  const preloader = new RoomPreloader();
  const stageMedia = new StageMediaCache(preloader.resources);
  const loadingScreen = new LoadingTransition(stage);
  let currentRoomId;
  const room1Surface = new Room1Surface(stage);
  const players = new Map();
  const initialMovies = new Map();
  let layered = null;
  let sound;
  let soundTrack;
  let preparation;
  let finishPresentation = () => {};
  function playerFor(id) {
    const Player = ROOMS[id].controller === 'room2plus' ? Room2PlusPlayer : ROOMS[id].controller === 'room5' ? Room5Player : ROOMS[id].controller === 'room4' ? Room4Player : ROOMS[id].controller === 'adventure' ? AdventurePlayer : LayerPlayer;
    if (!players.has(id)) players.set(id, new Player(stage, next => {
      changeRoom(id, next);
    }, audioManager));
    const player = players.get(id);
    if (!(player instanceof AdventurePlayer)) {
      document.addEventListener('visibilitychange', player.visibilityHandler);
      document.addEventListener('keydown', player.keyHandler);
    }
    return player;
  }
  let room;
  let index = 0;
  let clip;
  let movie;
  let transition;
  let ready = false;
  let debug = new URLSearchParams(location.search).get('debug') === '1';
  let point = '';

  function showPanel(title, detail, label, onClick) {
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
    const primed = warmup?.ready === true && warmup.source === source &&
      video.getAttribute('src') === source && video.readyState >= 2 && !video.seeking && !video.error;
    warmup?.cancel();
    // 準備済みフレームをタップ時にseekし直すと、iPadで再デコード待ちになる。
    if (primed) return true;
    if (video.getAttribute('src') !== source || video.error) {
      video.src = source;
    } else if (video.currentTime > 0) {
      video.currentTime = 0;
    }
    return false;
  }

  function warmNext(video, nextRoom, nextClip) {
    prepare(video, nextRoom, nextClip);
    return new Promise(resolve => {
      let frame, timer, settled = false;
      const warmup = {
        source: video.getAttribute('src'),
        ready: false,
        cancel() {
          clearTimeout(timer);
          if (frame !== undefined) video.cancelVideoFrameCallback(frame);
          video.removeEventListener('playing', primed);
          video.removeEventListener('loadeddata', primed);
          video.removeEventListener('error', failed);
          if (warmups.get(video) === warmup) warmups.delete(video);
          if (!settled) { settled = true; resolve(false); }
        },
      };
      function primed() {
        if (warmups.get(video) !== warmup || settled) return;
        // src交換前の動画面から遅れて届いたフレーム通知では、新素材をpauseしない。
        if (video.readyState < 2 || video.seeking || video.currentSrc !== video.src) {
          if ('requestVideoFrameCallback' in video) frame = video.requestVideoFrameCallback(primed);
          else video.addEventListener('loadeddata', primed, { once: true });
          return;
        }
        video.pause();
        warmup.ready = true;
        clearTimeout(timer);
        video.removeEventListener('playing', primed);
        video.removeEventListener('error', failed);
        settled = true;
        resolve(true);
      }
      function failed() {
        // 先頭フレームの確保後のpauseや、再利用前のplayから届く遅い失敗は無視する。
        if (settled || warmups.get(video) !== warmup) return;
        warmup.cancel();
        video.pause();
      }
      warmups.set(video, warmup);
      if ('requestVideoFrameCallback' in video) frame = video.requestVideoFrameCallback(primed);
      else video.addEventListener('playing', primed, { once: true });
      video.addEventListener('error', failed, { once: true });
      timer = setTimeout(failed, 15000);
      video.play().catch(failed);
    });
  }

  function playClip(initialVideo = null) {
    finishPresentation();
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
      target.style.clipPath = clip.hitShape === 'ellipse' ? 'ellipse(50% 50% at 50% 50%)' : '';
      target.style.borderRadius = clip.hitShape === 'ellipse' ? '50%' : '';
      target.setAttribute('aria-label', clip.label);
    }
    const incoming = initialVideo instanceof HTMLVideoElement ? initialVideo : movies.find(video => video !== movie);
    const preparedFrame = prepare(incoming, room, clip);

    let revealed = false;
    let presentationFrame;
    function waitForFrame() {
      if ('requestVideoFrameCallback' in incoming) presentationFrame = incoming.requestVideoFrameCallback(reveal);
      else {
        for (const event of ['playing', 'loadeddata', 'seeked']) incoming.addEventListener(event, reveal, { once: true, signal });
      }
    }
    signal.addEventListener('abort', () => {
      if (presentationFrame !== undefined) incoming.cancelVideoFrameCallback(presentationFrame);
    }, { once: true });

    function reveal() {
      if (signal.aborted || revealed) return;
      // 準備が間に合わない場合も、旧素材の遅い通知で表示入力を交換しない。
      if (incoming.readyState < 2 || incoming.seeking || incoming.currentSrc !== incoming.src) {
        waitForFrame();
        return;
      }
      revealed = true;
      sound?.detachVideo(movie);
      sound?.stopClip(soundTrack);
      const outgoing = movie;
      outgoing?.pause();
      // 次の動画を上に出し、旧動画面は合成完了までその下に残す。
      room1Surface.show(incoming, clip.id);
      incoming.classList.add('is-visible');
      if (outgoing && outgoing !== incoming) {
        outgoing.classList.add('is-retiring');
        outgoing.classList.remove('is-visible');
      }
      movie = incoming;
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

      const currentRoom = room;
      const following = currentRoom.clips[index + 1];
      const standby = movies.find(video => video !== movie);
      const warmFollowing = () => {
        if (signal.aborted || movie !== incoming) return;
        if (following) warmNext(standby, currentRoom, following);
        else if (Object.hasOwn(ROOMS, currentRoom.next) && ROOMS[currentRoom.next].engine !== 'layers') {
          const nextRoom = ROOMS[currentRoom.next];
          warmNext(standby, nextRoom, nextRoom.clips[0]);
        }
      };
      if (outgoing && outgoing !== incoming) {
        let firstFrame, secondFrame;
        const cleanup = () => {
          cancelAnimationFrame(firstFrame);
          cancelAnimationFrame(secondFrame);
          outgoing.classList.remove('is-retiring');
          if (finishPresentation === cleanup) finishPresentation = () => {};
        };
        finishPresentation = cleanup;
        firstFrame = requestAnimationFrame(() => {
          secondFrame = requestAnimationFrame(() => {
            cleanup();
            warmFollowing();
          });
        });
      } else warmFollowing();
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
    if (preparedFrame) {
      // 先頭フレームは先読み時にデコード済み。再開後のrVFCを待ち直さない。
      reveal();
    } else waitForFrame();
    incoming.play().catch(playbackError);
  }

  function changeRoom(from, next) {
    if (!loadingScreen.handles(from, next)) {
      if (Object.hasOwn(ROOMS, next)) enterRoom(next); else finishRun(next);
      return;
    }
    loadingScreen.run({
      stopPrevious: () => stopForLoad(next),
      prepare: signal => Object.hasOwn(ROOMS, next) ? prepareStage(next, signal) : Promise.resolve(),
      enter: () => Object.hasOwn(ROOMS, next) ? enterRoom(next) : finishRun(next),
      onCancel: () => { showPanel('電球くん', '', 'START', () => startRun('room1')); prepareStart('room1'); },
    });
  }

  function stopForLoad(next) {
    finishPresentation();
    transition?.abort();
    ready = false; clip = null; overlay.hidden = true; coordinates.hidden = true; panel.hidden = true;
    for (const player of players.values()) {
      player.deactivate(); player.stop();
      document.removeEventListener('visibilitychange', player.visibilityHandler);
      document.removeEventListener('keydown', player.keyHandler);
      player.root.onclick = null; player.root.onpointerdown = null; player.tapLayer?.replaceChildren();
    }
    layered = null; sound?.stopScope(); sound = null; soundTrack = null;
    for (const entry of initialMovies.values()) entry.sound.stopScope();
    initialMovies.clear();
    for (const video of movies) { warmups.get(video)?.cancel(); video.pause(); video.classList.remove('is-visible', 'is-retiring'); video.removeAttribute('src'); video.load(); }
    movie = null; room1Surface.dispose(); music.pause(); music.removeAttribute('src'); music.load();
    const keep = new Set(Object.hasOwn(ROOMS, next) ? stageMedia.initialPaths(ROOMS[next]) : []);
    stageMedia.releaseExcept(keep);
    for (const path of bufferedClips.keys()) if (!keep.has(path)) bufferedClips.delete(path);
  }

  async function prepareStage(id, signal = new AbortController().signal) {
    const config = ROOMS[id];
    await stageMedia.prepareInitial(config, signal);
    if (config.engine === 'layers') {
      const player = playerFor(id), token = (player.preparationToken ?? 0) + 1;
      player.preparationToken = token;
      const aborted = () => { if (player.preparationToken === token) player.stop(); };
      signal.addEventListener('abort', aborted, { once: true });
      try {
        if (signal.aborted) throw new DOMException('中止しました', 'AbortError');
        await player.start(id, { prewarm: true, resources: stageMedia.resources, resourceLoader: stageMedia });
        if (player.preparationToken !== token) throw new DOMException('中止しました', 'AbortError');
        if (!player.preparedChanges) throw player.prepareError ?? new Error('最初の映像を準備できません');
        await player.prepareSound();
      } catch (error) { if (player.preparationToken === token) player.stop(); throw error; }
      finally { signal.removeEventListener('abort', aborted); }
    } else {
      const path = config.directory + config.clips[0].file, video = movies[0], token = (video.preparationToken ?? 0) + 1;
      video.preparationToken = token;
      bufferedClips.set(path, stageMedia.resources.get(path));
      const scope = audioManager.createScope(config, path => bufferedClips.get(path) ?? path); scope.prepared = true;
      const audioVideos = audioManager.videoSettings(config, config.clips[0]).enabled ? [path] : [];
      initialMovies.set(id, { video, sound: scope, audioVideos });
      const aborted = () => { if (video.preparationToken === token) { warmups.get(video)?.cancel(); video.pause(); } scope.stopScope(); };
      signal.addEventListener('abort', aborted, { once: true });
      try { if (!await warmNext(video, config, config.clips[0])) throw new Error('最初の動画を準備できません'); await scope.prepare(audioVideos); }
      catch (error) { aborted(); if (initialMovies.get(id)?.sound === scope) initialMovies.delete(id); throw error; }
      finally { signal.removeEventListener('abort', aborted); }
    }
  }

  function enterRoom(id) {
    currentRoomId = id;
    finishPresentation();
    const previous = layered;
    previous?.deactivate();
    sound?.stopScope();
    sound = null;
    soundTrack = null;
    transition?.abort();
    room = ROOMS[id];
    index = 0;
    music.pause();
    action.disabled = false;
    panel.hidden = true;
    if (room.engine === 'layers') {
      room1Surface.hide();
      clip = null;
      ready = false;
      overlay.hidden = true;
      coordinates.hidden = true;
      for (const video of movies) {
        warmups.get(video)?.cancel();
        video.classList.remove('is-visible');
        video.pause();
      }
      movie = null;
      for (const video of movies) requestAnimationFrame(() => requestAnimationFrame(() => {
        if (video !== movie && !warmups.has(video)) {
          video.removeAttribute('src');
          video.load();
        }
      }));
      layered = playerFor(id);
      if (layered.preparedChanges) layered.activate();
      else if (location.protocol === 'file:') layered.start(id, { resources: preloader.resources });
      else throw new Error('次のROOMの準備が完了していません: ' + id);
    } else {
      layered = null;
      const entry = initialMovies.get(id);
      sound = entry?.sound ?? audioManager.createScope(room, path => bufferedClips.get(path) ?? path);
      sound.prepared = false;
      sound.startRoom();
      playClip(entry?.video);
      initialMovies.delete(id);
    }
    // 旧ROOMはすでに非表示。切り替え後に再生資源を解放する。
    if (previous && previous !== layered) {
      const revision = previous.revision;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!previous.active && previous.revision === revision) previous.stop();
      }));
    }
  }

  function finishRun(nextRoomId) {
    room1Surface.hide();
    finishPresentation();
    transition?.abort();
    layered?.deactivate();
    layered?.stop();
    layered = null;
    sound?.stopScope();
    sound = null;
    soundTrack = null;
    clip = null;
    ready = false;
    overlay.hidden = true;
    coordinates.hidden = true;
    for (const video of movies) {
      warmups.get(video)?.cancel();
      video.pause();
      video.classList.remove('is-visible');
    }
    movie = null;
    const detail = /^room[4-7]$/.test(nextRoomId) ? nextRoomId.toUpperCase() + 'に到達しました。つづきは制作中です' : 'つづきは制作中です';
    showPanel('おしまい', detail, 'もう一度遊ぶ', async () => {
      await prepareStart('room1');
      await startRun('room1');
    });
    action.focus();
  }

  function advance() {
    index += 1;
    if (index < room.clips.length) {
      playClip();
      return;
    }
    if (loadingScreen.handles(currentRoomId, room.next)) { changeRoom(currentRoomId, room.next); return; }
    if (Object.hasOwn(ROOMS, room.next)) {
      enterRoom(room.next);
      return;
    }
    finishRun();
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
  showPanel('電球くん', '', 'START', () => startRun(firstRoomId));

  async function startRun(id) {
    action.disabled = true;
    try {
      await preparation;
      await Promise.all([
        ...[...players.values()].filter(player => player.preparing).map(player => player.prepareSound()),
        ...[...initialMovies.values()].map(entry => entry.sound.prepare(entry.audioVideos)),
      ]);
      enterRoom(id);
    } catch (error) {
      showPanel('準備できませんでした', error.message, 'もう一度試す', () => prepareStart(id));
      action.disabled = false;
    }
  }

  function prepareStart(id = firstRoomId) {
    action.disabled = true;
    message.hidden = false;
    preparation = (async () => {
      for (const player of players.values()) { player.deactivate(); player.stop(); }
      for (const entry of initialMovies.values()) entry.sound.stopScope();
      initialMovies.clear();
      const future = loadingScreen.config.routes.some(route => route.split(':')[1] === id);
      const keep = new Set(future ? stageMedia.initialPaths(ROOMS[id]) : preloader.sequence(id).flatMap(roomId => preloader.paths(roomId)));
      stageMedia.releaseExcept(keep);
      for (const path of bufferedClips.keys()) if (!keep.has(path)) bufferedClips.delete(path);
      if (future) await prepareStage(id);
      const ids = future ? [] : await preloader.load(id, (done, total) => {
        message.textContent = '動画を準備しています（' + done + ' / ' + total + '）';
      });
      for (const [path, url] of preloader.resources) bufferedClips.set(path, url);
      for (const current of location.protocol === 'file:' ? [id] : ids) {
        const config = ROOMS[current];
        if (config.engine === 'layers') await playerFor(current).prewarm(current, preloader.resources);
        else {
          const video = movies[0];
          const scope = audioManager.createScope(config, path => bufferedClips.get(path) ?? path);
          scope.prepared = true;
          const audioVideos = config.clips.filter(item => audioManager.videoSettings(config, item).enabled)
            .map(item => config.directory + item.file);
          initialMovies.set(current, { video, sound: scope, audioVideos });
          if (!await warmNext(video, config, config.clips[0])) throw new Error('最初の動画を再生できません');
        }
      }
      message.hidden = true;
      action.textContent = 'START';
      action.onclick = () => { audioManager.unlock(); startRun(id); };
      action.disabled = false;
    })();
    preparation.catch(error => {
      showPanel('準備できませんでした', error.message, 'もう一度試す', () => prepareStart(id));
      action.disabled = false;
    });
    return preparation;
  }

  prepareStart();
})();
