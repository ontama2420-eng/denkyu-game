// ROOM2以降の設定駆動レイヤープレイヤー。ROOM1の再生経路とは独立している。
class LayerPlayer {
  constructor(stage, onNext, audioManager = new GameAudioManager()) {
    this.stage = stage;
    this.onNext = onNext;
    this.audioManager = audioManager;
    this.root = document.createElement('div');
    this.root.id = 'layer-scene';
    this.root.className = 'layer-scene';
    this.root.hidden = true;
    stage.append(this.root);
    this.tracks = new Map();
    this.retired = new Map();
    this.resources = new Map();
    this.keySurfaces = [];
    this.layerSurfaces = new Map();
    this.layerJobs = new Map();
    this.pending = null;
    this.revision = 0;
    this.frame = null;
    this.debug = false;
    this.busy = false;
    this.active = false;
    this.visibilityHandler = () => {
      if (!this.active || this.preparing) return;
      this.lastTime = performance.now();
      for (const [id, track] of this.tracks) {
        if (track.node instanceof HTMLVideoElement && !track.finished && !track.clip.still) {
          if (document.hidden) track.node.pause();
          else this.playTrack(id, track);
        }
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.keyHandler = event => {
      if (this.active && !this.preparing && event.key.toLowerCase() === 'd' && !event.repeat) {
        this.debug = !this.debug;
        this.drawDebug();
      }
    };
    document.addEventListener('keydown', this.keyHandler);
  }

  async start(id, callbacks = {}) {
    this.stop();
    this.startCallbacks = callbacks;
    this.preparing = Boolean(callbacks.prewarm);
    this.active = true;
    this.id = id;
    this.room = ROOMS[id];
    this.sound = this.audioManager.createScope(this.room, path => this.resources.get(path) ?? path);
    this.sound.prepared = this.preparing;
    this.roomAudioStarted = false;
    const query = new URLSearchParams(location.search);
    this.debug = query.has('debug') ? query.get('debug') === '1' : Boolean(this.room.debug);
    this.root.hidden = false;
    this.root.classList.toggle('is-preparing', this.preparing);
    this.root.style.opacity = this.preparing ? '0' : '';
    if (this.preparing) this.root.removeAttribute('id');
    else this.root.id = 'layer-scene';
    this.root.replaceChildren();
    this.hosts = new Map(this.room.layers.map(layer => {
      const host = document.createElement('div');
      host.className = 'scene-layer';
      host.dataset.layer = layer.id;
      host.style.zIndex = layer.z;
      this.root.append(host);
      return [layer.id, host];
    }));
    this.tapLayer = document.createElement('div');
    this.tapLayer.className = 'scene-taps';
    this.debugOutput = document.createElement('output');
    this.debugOutput.className = 'scene-debug';
    this.status = document.createElement('div');
    this.status.className = 'scene-status';
    this.root.append(this.tapLayer, this.debugOutput, this.status);
    this.root.onclick = () => {
      if (!this.busy && this.room.states[this.state]?.retryOnTap) this.start(this.id);
    };
    this.root.onpointerdown = event => {
      const bounds = this.root.getBoundingClientRect();
      this.point = [
        Math.floor((event.clientX - bounds.left) * REFERENCE.width / bounds.width),
        Math.floor((event.clientY - bounds.top) * REFERENCE.height / bounds.height),
      ];
      this.drawDebug();
    };
    const revision = this.revision;
    this.loader = new AbortController();
    this.status.textContent = '動画を準備しています';
    try {
      // 本番素材の部屋単位先読み。ファイル直開きではブラウザの通常読み込みを使う。
      if (Object.hasOwn(callbacks, 'resources')) this.sharedResources = callbacks.resources;
      if (Object.hasOwn(callbacks, 'resourceLoader')) this.resourceLoader = callbacks.resourceLoader;
      this.ownsResources = !this.sharedResources;
      if (this.sharedResources) {
        for (const path of Object.values(this.room.clips).flatMap(clip =>
          clip.src ? [clip.src] : clip.sources ? [this.chooseSource(clip)] : [])) {
          if (!this.sharedResources.has(path)) {
            if (!this.resourceLoader) throw new Error('動画の先読みが完了していません: ' + path);
          } else this.resources.set(path, this.sharedResources.get(path));
        }
      } else if (location.protocol !== 'file:') {
        const paths = new Set(Object.values(this.room.clips).flatMap(clip =>
          clip.src ? [clip.src] : clip.sources ? [this.chooseSource(clip)] : []));
        const loader = this.loader;
        const timer = setTimeout(() => loader.abort(), 45000);
        try {
          await Promise.all([...paths].map(async path => {
            const response = await fetch(path, { signal: loader.signal });
            if (!response.ok) throw new Error(path);
            const blob = await response.blob();
            if (revision === this.revision) this.resources.set(path, URL.createObjectURL(blob));
          }));
        } finally {
          clearTimeout(timer);
        }
      }
      if (revision !== this.revision) return;
      this.status.textContent = '';
      if (Object.values(this.room.clips).some(clip => clip.chromaKey && (!clip.fallback || this.resources.get(clip.src)))) {
        for (let i = 0; i < 2; i++) this.keySurfaces.push(new ChromaKeySurface(error => this.fail(error)));
      }
      this.audioVideos = Object.values(this.room.clips).filter(clip =>
        !clip.placeholder && !['image', 'screen'].includes(clip.kind) &&
        this.audioManager.videoSettings(this.room, clip).enabled)
        .map(clip => clip.src ?? this.chooseSource(clip))
        .filter(path => !this.resourceLoader || this.resources.get(path));
      if (this.sound.paths(this.audioVideos).length) this.status.textContent = '音声を準備しています';
      await this.prepareSound();
      if (revision !== this.revision) return;
      this.status.textContent = '';
      this.lastTime = performance.now();
      this.tick = now => {
        if (!this.active) return;
        const elapsed = document.hidden ? 0 : (now - this.lastTime) / 1000;
        this.lastTime = now;
        for (const [id, track] of this.tracks) {
          if (track.clip.placeholder && track.clip.kind !== 'image' && !track.finished) {
            track.time += elapsed;
            const duration = track.clip.duration;
            this.playCues(track, Math.min(track.time, duration));
            if (track.time >= duration) {
              track.time %= duration;
              this.boundary(id, track);
              if (this.busy) break;
            }
            track.node.style.setProperty('--progress', track.finished ? 1 : track.time / duration);
          } else if (track.node instanceof HTMLVideoElement && !track.finished) {
            this.playCues(track, track.node.currentTime);
          }
        }
        this.drawDebug();
        this.frame = requestAnimationFrame(this.tick);
      };
      if (this.preparing) {
        const transaction = new AbortController();
        this.transaction = transaction;
        const state = this.room.states[this.room.initial];
        const preparedChanges = await Promise.all(Object.entries(state.layers ?? {}).map(async ([layer, id]) =>
          [layer, id === null ? null : await this.makeTrack(layer, id, transaction.signal, false)]));
        if (revision !== this.revision) return;
        this.preparedChanges = preparedChanges;
        for (const [layer, track] of this.preparedChanges) if (track?.keyed) this.prepareKeyed(layer, track);
        this.busy = false;
        return;
      }
      this.frame = requestAnimationFrame(this.tick);
      await this.go(this.room.initial);
      if (this.active && this.startCallbacks === callbacks && !this.busy && this.state) callbacks.ready?.();
    } catch (error) {
      if (revision === this.revision) {
        this.loader.abort();
        this.prepareError = error;
        this.fail(error);
      }
    }
  }

  async prewarm(id, resources) {
    await this.start(id, { prewarm: true, resources });
    if (!this.preparedChanges) throw this.prepareError ?? new Error('映像を準備できません: ' + id);
    return this;
  }

  prepareSound() { return this.sound.prepare(this.audioVideos ?? []); }

  activate() {
    if (!this.preparedChanges) throw new Error('最初の映像の準備が完了していません');
    const changes = this.preparedChanges;
    this.preparedChanges = null;
    this.preparing = false;
    this.sound.prepared = false;
    this.root.id = 'layer-scene';
    this.root.classList.remove('is-preparing');
    this.root.style.opacity = '';
    this.root.hidden = false;
    for (const [, track] of changes) track?.renderer?.draw();
    for (const [layer, track] of changes) this.showTrack(layer, track);
    this.transaction = null;
    this.state = this.room.initial;
    this.root.dataset.state = this.state;
    this.busy = false;
    this.roomAudioStarted = true;
    this.sound.startRoom();
    this.sound.enterState(this.room.states[this.state]);
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
    this.drawTargets();
    this.drawDebug();
  }

  deactivate() {
    this.active = false;
    this.root.hidden = true;
    this.root.removeAttribute('id');
    cancelAnimationFrame(this.frame);
    for (const track of this.tracks.values()) if (track.node instanceof HTMLVideoElement) track.node.pause();
    this.sound?.stopScope();
  }

  chooseSource(clip) {
    const probe = document.createElement('video');
    const source = clip.sources.find(item => probe.canPlayType(item.type));
    if (!source) throw new Error('この端末で再生できる動画形式がありません');
    return source.src;
  }

  async ensureClip(clip, signal) {
    if (!this.resourceLoader || clip.placeholder || !(clip.src || clip.sources)) return;
    const path = clip.src ?? this.chooseSource(clip);
    if (!this.resources.has(path)) this.resources.set(path, await this.resourceLoader.get(path, { optional: !!clip.fallback, signal }));
  }

  async makeTrack(layer, clipId, signal, keepPlaying, clipOverride) {
    const clip = clipOverride ?? this.room.clips[clipId];
    if (!clip) throw new Error('未登録の動画 ' + clipId);
    if (this.resourceLoader) await this.ensureClip(clip, signal);
    if (clip.placeholder && clip.kind !== 'image' && !(clip.duration > 0)) {
      throw new Error('仮動画のdurationは0より大きい秒数にしてください ' + clipId);
    }
    let node;
    if (clip.placeholder) {
      node = document.createElement('div');
      node.className = 'scene-placeholder';
      const [x, y, width, height] = clip.placeholder.rect;
      Object.assign(node.style, {
        left: x / REFERENCE.width * 100 + '%',
        top: y / REFERENCE.height * 100 + '%',
        width: width / REFERENCE.width * 100 + '%',
        height: height / REFERENCE.height * 100 + '%',
        background: clip.placeholder.color,
      });
      const label = document.createElement('span');
      label.className = 'placeholder-label';
      label.textContent = clip.label;
      node.append(label);
      for (const part of clip.placeholder.parts ?? []) {
        const shape = document.createElement('div');
        shape.className = 'scene-placeholder placeholder-part';
        const [px, py, pw, ph] = part.rect;
        Object.assign(shape.style, {
          left: (px - x) / width * 100 + '%', top: (py - y) / height * 100 + '%',
          width: pw / width * 100 + '%', height: ph / height * 100 + '%',
          background: part.color,
        });
        const title = document.createElement('span');
        title.className = 'placeholder-label';
        title.textContent = part.label;
        shape.append(title);
        node.append(shape);
      }
      if (clip.placeholder.parts) label.hidden = true;
    } else if (clip.kind === 'screen') {
      node = document.createElement('section');
      node.className = 'scene-end-screen';
      const heading = document.createElement('h1');
      heading.textContent = clip.label;
      const instruction = document.createElement('p');
      instruction.textContent = clip.instruction ?? '';
      node.append(heading, instruction);
    } else {
      node = document.createElement(clip.kind === 'image' ? 'img' : 'video');
      node.className = 'scene-media' + (clip.chromaKey ? ' key-source' : '');
      const path = clip.src ?? this.chooseSource(clip);
      if (node instanceof HTMLVideoElement) {
        node.playsInline = true;
        // 動画内音声も共通管理で再生し、準備中の音漏れとiPadのunmute停止を避ける。
        node.muted = true;
        node.preload = 'auto';
        node.loop = Boolean(clip.loop);
      }
      node.src = this.resources.get(path) ?? path;
    }
    const track = { layer, clipId, clip, node, display: node, time: 0, finished: false, playedCues: new Set() };
    node.dataset.kind = clip.kind ?? 'video';
    node.dataset.clip = clipId;
    node.style.zIndex = this.room.layers.find(item => item.id === layer).z;
    if (clip.placement && !clip.placeholder) MediaPlacement.apply(node, clip.placement, Number(node.style.zIndex));
    node.style.opacity = '0';
    // 将来の合成は、このトラック用ラッパー／描画アダプターを拡張する。
    this.hosts.get(layer).append(node);
    signal.addEventListener('abort', () => this.releaseTrack(track), { once: true });
    if (!clip.placeholder && clip.kind !== 'screen') {
      try { await this.firstFrame(node, signal, keepPlaying && !clip.still); }
      catch (error) { this.releaseTrack(track); throw error; }
    }
    if (clip.still && node instanceof HTMLVideoElement) node.pause();
    if (signal.aborted) throw new DOMException('切り替えを中止', 'AbortError');
    const surfaceGroup = this.room.layers.find(item => item.id === layer).displaySurface;
    if ((clip.chromaKey || surfaceGroup) && !clip.still && node instanceof HTMLVideoElement) {
      // 準備中は元動画だけを隠して再生し、表示確定時にレイヤー共通の描画面へ渡す。
      track.keyed = true;
      if (surfaceGroup) track.surfaceGroup = surfaceGroup;
    } else if (clip.chromaKey) {
      let renderer = this.keySurfaces.find(surface => !surface.inUse && !surface.layer);
      if (!renderer) {
        renderer = new ChromaKeySurface(error => this.fail(error));
        this.keySurfaces.push(renderer);
      }
      renderer.bind(node, clip.chromaKey);
      if (clip.still) {
        // 静止前景は一度だけ透過画像として保持し、動画交換時のWebGL再合成から切り離す。
        const canvas = document.createElement('canvas');
        canvas.className = 'scene-media keyed-video still-keyed';
        canvas.width = renderer.canvas.width;
        canvas.height = renderer.canvas.height;
        const context = canvas.getContext('2d');
        if (!context) { renderer.release(); throw new Error('前景の画像を準備できません'); }
        context.drawImage(renderer.canvas, 0, 0);
        renderer.release();
        track.display = canvas;
      } else {
        track.renderer = renderer;
        track.display = renderer.canvas;
      }
      if (clip.placement) MediaPlacement.apply(track.display, clip.placement, Number(node.style.zIndex));
      track.display.dataset.clip = clipId;
      track.display.style.zIndex = node.style.zIndex;
      track.display.style.opacity = '0';
      this.hosts.get(layer).append(track.display);
    }
    return track;
  }

  firstFrame(node, signal, keepPlaying) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('動画の読み込みがタイムアウトしました')), 30000);
      let frame;
      const cleanup = () => {
        clearTimeout(timer);
        node.removeEventListener('error', failed);
        node.removeEventListener('load', loaded);
        node.removeEventListener('loadeddata', loaded);
        signal.removeEventListener('abort', aborted);
        if (frame !== undefined) node.cancelVideoFrameCallback(frame);
      };
      const done = error => { cleanup(); error ? reject(error) : resolve(); };
      const failed = () => done(new Error('素材を読み込めません ' + node.getAttribute('src')));
      const aborted = () => done(new DOMException('切り替えを中止', 'AbortError'));
      const loaded = () => {
        if (node instanceof HTMLVideoElement) {
          if ('requestVideoFrameCallback' in node) {
            frame = node.requestVideoFrameCallback(() => {
              // 複数レイヤーは全素材が揃うまで先頭で待ち、同時に開始する。
              if (!keepPlaying) node.pause();
              done();
            });
          } else { if (!keepPlaying) node.pause(); done(); }
        } else done();
      };
      signal.addEventListener('abort', aborted, { once: true });
      node.addEventListener('error', failed, { once: true });
      if (node instanceof HTMLVideoElement) {
        node.addEventListener('loadeddata', loaded, { once: true });
        node.play().catch(done);
      } else node.addEventListener('load', loaded, { once: true });
    });
  }

  async go(name) {
    if (!this.active || this.preparing) return;
    if (name === '$next') {
      const next = this.room.next;
      const revision = this.revision;
      this.onNext(next);
      if (this.active && this.revision === revision) this.stop();
      return;
    }
    if (!this.active) return;
    this.transaction?.abort();
    const transaction = new AbortController();
    this.transaction = transaction;
    const revision = ++this.revision;
    const state = this.room.states[name];
    for (const id of Object.keys(state.layers ?? {})) {
      this.layerJobs.get(id)?.abort();
      this.layerJobs.delete(id);
    }
    this.destination = name;
    this.busy = true;
    const completedReservation = this.pending?.to === name ? this.pending : null;
    this.pending = null;
    // 予約取消後は、元のループ設定を復元する。
    for (const [id, track] of this.tracks) {
      if (completedReservation?.layer === id) continue;
      if (track.node instanceof HTMLVideoElement) {
        track.node.loop = Boolean(track.clip.loop);
        if (track.clip.loop && track.node.ended) this.playTrack(id, track);
      }
    }
    this.drawTargets();
    try {
      const keepPlaying = Object.values(state.layers ?? {}).filter(clipId => clipId !== null).length === 1;
      const changes = await Promise.all(Object.entries(state.layers ?? {}).map(async ([layer, clipId]) => {
        const track = clipId === null ? null : await this.makeTrack(layer, clipId, transaction.signal, keepPlaying);
        return [layer, track];
      }));
      if (revision !== this.revision || !this.active) return;
      // 全ての最初のフレームが揃ってから、同一描画フレーム内で表示を交換する。
      await this.present(changes, transaction.signal);
      if (revision !== this.revision || !this.active) return;
      // アクティブなトラックは次のトランザクションのabortで破棄しない。
      this.transaction = null;
      this.state = name;
      this.destination = null;
      this.root.dataset.state = name;
      this.busy = false;
      for (const [id, track] of this.tracks) {
        // 表示の確定前にendedが届いた場合も、自動遷移を取りこぼさない。
        if (track.finished && !track.clip.loop) {
          this.boundary(id, track);
          if (this.busy || !this.active) break;
        }
      }
      if (!this.roomAudioStarted) {
        this.roomAudioStarted = true;
        if (!state.retryOnTap) this.sound.startRoom();
      }
      this.sound.enterState(state);
      this.drawTargets();
      this.drawDebug();
    } catch (error) {
      transaction.abort();
      if (revision === this.revision && error.name !== 'AbortError') this.fail(error);
    }
  }

  boundary(id, track) {
    if (!this.active || this.preparing) return;
    if (this.tracks.get(id) !== track) return;
    if (!track.clip.loop) this.playCues(track, track.clip.placeholder ? track.clip.duration : track.node.duration);
    if (this.busy) {
      if (!track.clip.loop) track.finished = true;
      return;
    }
    if (this.pending?.layer === id) {
      this.go(this.pending.to);
      return;
    }
    if (!track.clip.loop) {
      track.finished = true;
      if (track.clip.nextClip) {
        this.continueTrack(id, track);
        return;
      }
      const next = this.room.states[this.state]?.ended?.[id];
      if (next) this.go(next);
    }
  }

  showTrack(layer, track) {
    this.hosts.get(layer).style.zIndex = track?.clip.placement?.z ?? this.room.layers.find(item => item.id === layer).z;
    const previous = this.tracks.get(layer);
    if (previous) this.retireTrack(previous);
    this.tracks.delete(layer);
    if (!track) return;
    this.tracks.set(layer, track);
    track.display.style.opacity = '';
    if (!track.renderer) track.node.style.opacity = '';
    if (track.node instanceof HTMLVideoElement) {
      track.node.addEventListener('ended', () => this.boundary(layer, track));
      this.sound.attachVideo(track.node, track.clip, track.clip.src ?? this.chooseSource(track.clip));
      if (track.node.paused && !track.clip.still) this.playTrack(layer, track);
    }
  }

  prepareKeyed(layer, track) {
    const surfaceId = track.surfaceGroup ?? layer;
    let renderer = this.layerSurfaces.get(surfaceId);
    if (!renderer) {
      renderer = this.keySurfaces.find(surface => !surface.inUse && !surface.layer);
      if (!renderer) {
        renderer = new ChromaKeySurface(error => this.fail(error));
        this.keySurfaces.push(renderer);
      }
      renderer.layer = surfaceId;
      this.layerSurfaces.set(surfaceId, renderer);
    }
    for (const previous of this.tracks.values()) {
      if (previous.renderer !== renderer) continue;
      // 同じ面を別の論理レイヤーへ引き継ぐ場合も、旧動画の片付けから保護する。
      previous.renderer = null;
      previous.display = previous.node;
    }
    renderer.bind(track.node, track.clip.chromaKey ?? { enabled: false });
    track.renderer = renderer;
    track.display = renderer.canvas;
    track.display.style.zIndex = this.room.layers.find(item => item.id === layer).z;
    track.display.dataset.clip = track.clipId;
    if (track.clip.placement || renderer.hadPlacement) MediaPlacement.apply(track.display, track.clip.placement, Number(track.display.style.zIndex));
    renderer.hadPlacement = !!track.clip.placement;
    const host = track.surfaceGroup ? this.root : this.hosts.get(layer);
    if (track.surfaceGroup) track.display.dataset.surface = track.surfaceGroup;
    if (track.display.parentNode !== host) host.append(track.display);
  }

  playTrack(layer, track) {
    track.node.play().catch(error => {
      // 交換・退出で取り下げた動画の遅いplay失敗から、現在の画面をエラー表示にしない。
      if (this.active && this.tracks.get(layer) === track && error.name !== 'AbortError') this.fail(error);
    });
  }

  present(changes, signal) {
    return new Promise((resolve, reject) => {
      let frame;
      const aborted = () => {
        cancelAnimationFrame(frame);
        reject(new DOMException('切り替えを中止', 'AbortError'));
      };
      if (signal.aborted) { aborted(); return; }
      signal.addEventListener('abort', aborted, { once: true });
      frame = requestAnimationFrame(() => {
        signal.removeEventListener('abort', aborted);
        if (signal.aborted) { aborted(); return; }
        try {
          // 非表示で準備したWebGLバッファも、表示を交換する描画フレームで再描画する。
          for (const track of this.tracks.values()) track.renderer?.draw();
          for (const [layer, track] of changes) if (track?.keyed) this.prepareKeyed(layer, track);
          for (const [, track] of changes) track?.renderer?.draw();
          for (const [layer, track] of changes) this.showTrack(layer, track);
          resolve();
        } catch (error) { reject(error); }
      });
    });
  }

  retireTrack(track) {
    this.sound?.stopClip(track);
    this.sound?.detachVideo(track.node);
    if (track.node instanceof HTMLVideoElement) track.node.pause();
    track.node.style.opacity = '0';
    track.display.style.opacity = '0';
    // 旧動画のsrcをすぐ消すと、iPadの合成前にその動画面が解放されることがある。
    const pending = {};
    this.retired.set(track, pending);
    pending.frame = requestAnimationFrame(() => {
      pending.frame = requestAnimationFrame(() => this.releaseTrack(track));
    });
  }

  async continueTrack(id, current) {
    if (!this.active || this.tracks.get(id) !== current || this.layerJobs.has(id)) return;
    const controller = new AbortController();
    this.layerJobs.set(id, controller);
    try {
      const next = await this.makeTrack(id, current.clip.nextClip, controller.signal, true);
      if (controller.signal.aborted || !this.active || this.tracks.get(id) !== current) {
        this.releaseTrack(next);
        return;
      }
      await this.present([[id, next]], controller.signal);
      this.drawTargets();
      this.drawDebug();
    } catch (error) {
      controller.abort();
      if (this.active && error.name !== 'AbortError') this.fail(error);
    } finally {
      if (this.layerJobs.get(id) === controller) this.layerJobs.delete(id);
    }
  }

  canTap(route) {
    const condition = route.whenClip;
    return !condition || this.tracks.get(condition.layer)?.clipId === condition.id;
  }

  tap(id) {
    if (this.busy && this.room.states[this.state]?.lockDuringTransition) return;
    const route = this.room.states[this.state]?.taps?.[id];
    if (!route || !this.canTap(route)) return;
    if (this.busy && (route.afterLoop || this.destination === route.to)) return;
    if (!route.afterLoop) {
      this.go(route.to);
      return;
    }
    if (this.pending) return;
    const track = this.tracks.get(route.afterLoop);
    if (!track?.clip.loop) return;
    this.pending = { layer: route.afterLoop, to: route.to };
    // native loopを解除すると、現在の周回のendedで確実に切り替えられる。
    if (track.node instanceof HTMLVideoElement) track.node.loop = false;
    this.drawDebug();
  }

  drawTargets() {
    this.tapLayer.replaceChildren();
    const state = this.room.states[this.state];
    if (!state) return;
    if (this.busy && state.lockDuringTransition) return;
    if (state.retryOnTap) {
      const retry = document.createElement('button');
      retry.className = 'scene-retry';
      retry.setAttribute('aria-label', '画面をタップして' + this.id.toUpperCase() + 'をやり直す');
      retry.onclick = event => { event.stopPropagation(); this.start(this.id); };
      this.tapLayer.append(retry);
      return;
    }
    for (const id of Object.keys(state.taps ?? {})) {
      const route = state.taps[id];
      if (!this.canTap(route)) continue;
      if (this.busy && (route.afterLoop || this.destination === route.to)) continue;
      const config = this.room.targets[id];
      if (config.followLayer && !this.tracks.has(config.followLayer)) continue;
      const [x, y, width, height] = config.followLayer ? MediaPlacement.targetRect(config, this.tracks) : config.rect;
      const button = document.createElement('button');
      button.className = 'scene-target';
      button.dataset.target = id;
      button.setAttribute('aria-label', config.label);
      button.style.zIndex = config.priority ?? 0;
      Object.assign(button.style, {
        left: x / REFERENCE.width * 100 + '%', top: y / REFERENCE.height * 100 + '%',
        width: width / REFERENCE.width * 100 + '%', height: height / REFERENCE.height * 100 + '%',
      });
      button.onclick = event => { event.stopPropagation(); this.tap(id); };
      this.tapLayer.append(button);
    }
  }

  drawDebug() {
    if (!this.active) return;
    this.root.classList.toggle('scene-debugging', this.debug);
    this.debugOutput.hidden = !this.debug;
    if (!this.debug) return;
    const tracks = [...this.tracks].map(([id, track]) => {
      const time = track.node instanceof HTMLVideoElement ? track.node.currentTime : track.time;
      const duration = track.node instanceof HTMLVideoElement ? track.node.duration : track.clip.duration;
      const mode = track.clip.still || ['image', 'screen'].includes(track.clip.kind) ? '静止画' : track.clip.loop ? 'ループ' : '1回';
      const key = track.clip.chromaKey;
      return `${id} / ${track.clip.label} / ${mode} / ${time.toFixed(1)}秒 / 長さ ${duration ?? '静止画'}` +
        (key ? ` / キー ${key.color} 範囲 ${key.similarity} 輪郭 ${key.smoothness} 緑縁 ${key.spill}` : '');
    });
    const targets = Object.keys(this.room.states[this.state]?.taps ?? {}).map(id =>
      `${id} 判定 [${(this.room.targets[id].followLayer ? MediaPlacement.targetRect(this.room.targets[id], this.tracks) : this.room.targets[id].rect).join(', ')}]`);
    this.debugOutput.textContent = [
      `${this.id} / ${this.state ?? '準備中'}`,
      this.busy ? '切り替え準備中' : this.pending ? `切り替え予約 ${this.pending.layer} → ${this.pending.to}` : '予約なし',
      ...tracks, ...targets, this.point && `座標 ${this.point.join(', ')}`,
      this.room.layers.some(layer => layer.id === 'foreground') && `前景 ${this.tracks.has('foreground') ? '表示' : '非表示'}`,
      this.cueLog,
      this.sound?.summary(),
    ].filter(Boolean).join('\n');
  }

  playCues(track, time) {
    this.sound?.cues(track, time, cue => {
      const configured = this.sound.definition(cue.sound ? this.sound.catalog[cue.sound] : cue).src;
      this.cueLog = `効果音合図 ${cue.label ?? track.clipId} / ${cue.time}秒 / ${configured ? '音声設定あり' : '音声未設定'}`;
      this.root.dispatchEvent(new CustomEvent('scene-sound-cue', {
        detail: { clipId: track.clipId, ...cue },
      }));
    });
  }

  fail(error) {
    if (!this.active) return;
    this.startCallbacks?.error?.();
    this.busy = true;
    this.drawTargets();
    this.status.replaceChildren();
    const text = document.createElement('p');
    text.textContent = error.message;
    const retry = document.createElement('button');
    retry.textContent = '読み込みをやり直す';
    retry.onclick = event => { event.stopPropagation(); this.start(this.id); };
    this.status.append(text, retry);
  }

  releaseTrack(track) {
    if (track.released) return;
    track.released = true;
    const pending = this.retired.get(track);
    if (pending) {
      cancelAnimationFrame(pending.frame);
      this.retired.delete(track);
    }
    this.sound?.stopClip(track);
    this.sound?.detachVideo(track.node);
    const persistent = track.renderer && this.layerSurfaces.get(track.surfaceGroup ?? track.layer) === track.renderer;
    if (track.renderer && (!persistent || track.renderer.video === track.node)) track.renderer.release(!persistent);
    if (track.node instanceof HTMLVideoElement) {
      track.node.pause();
      track.node.removeAttribute('src');
      track.node.load();
    }
    track.node.remove();
    if (track.display !== track.node && !persistent) track.display.remove();
  }

  captureFrame() {
    const canvas = document.createElement('canvas');
    canvas.width = REFERENCE.width;
    canvas.height = REFERENCE.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const layer of [...this.room.layers].sort((a, b) => a.z - b.z)) {
      const track = this.tracks.get(layer.id);
      if (!track) continue;
      const display = track.display;
      if (display instanceof HTMLCanvasElement || display instanceof HTMLImageElement ||
          (display instanceof HTMLVideoElement && display.readyState >= 2)) {
        context.drawImage(display, 0, 0, canvas.width, canvas.height);
      } else if (track.clip.placeholder) {
        for (const part of [track.clip.placeholder, ...(track.clip.placeholder.parts ?? [])]) {
          context.fillStyle = part.color;
          context.fillRect(...part.rect);
        }
      }
    }
    return canvas;
  }

  stop() {
    this.active = false;
    this.revision += 1;
    this.loader?.abort();
    this.transaction?.abort();
    this.transaction = null;
    for (const controller of this.layerJobs.values()) controller.abort();
    this.layerJobs.clear();
    cancelAnimationFrame(this.frame);
    for (const track of this.tracks.values()) this.releaseTrack(track);
    this.tracks.clear();
    for (const track of this.retired.keys()) this.releaseTrack(track);
    for (const renderer of this.keySurfaces) renderer.dispose();
    this.keySurfaces.length = 0;
    this.layerSurfaces.clear();
    if (this.ownsResources !== false) for (const source of this.resources.values()) URL.revokeObjectURL(source);
    this.resources.clear();
    this.sound?.stopScope();
    this.sound = null;
    this.pending = null;
    this.state = null;
    this.destination = null;
    this.point = null;
    this.cueLog = null;
    this.startCallbacks = null;
    this.preparedChanges = null;
    this.preparing = false;
    this.prepareError = null;
    this.root.hidden = true;
  }
}
