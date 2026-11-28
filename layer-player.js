// ROOM2以降の設定駆動レイヤープレイヤー。ROOM1の再生経路とは独立している。
class LayerPlayer {
  constructor(stage, onNext) {
    this.stage = stage;
    this.onNext = onNext;
    this.root = document.createElement('div');
    this.root.id = 'layer-scene';
    this.root.hidden = true;
    stage.append(this.root);
    this.tracks = new Map();
    this.resources = new Map();
    this.pending = null;
    this.revision = 0;
    this.frame = null;
    this.debug = false;
    this.busy = false;
    this.active = false;
    this.audio = new Audio();
    this.effect = new Audio();
    this.audio.loop = true;
    this.audio.playsInline = true;
    this.effect.playsInline = true;
    this.visibilityHandler = () => {
      this.lastTime = performance.now();
      for (const track of this.tracks.values()) {
        if (track.node instanceof HTMLVideoElement && !track.finished) {
          if (document.hidden) track.node.pause();
          else track.node.play().catch(error => this.fail(error));
        }
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.keyHandler = event => {
      if (this.active && event.key.toLowerCase() === 'd' && !event.repeat) {
        this.debug = !this.debug;
        this.drawDebug();
      }
    };
    document.addEventListener('keydown', this.keyHandler);
  }

  async start(id) {
    this.stop();
    this.active = true;
    this.id = id;
    this.room = ROOMS[id];
    const query = new URLSearchParams(location.search);
    this.debug = query.has('debug') ? query.get('debug') === '1' : Boolean(this.room.debug);
    this.root.hidden = false;
    this.root.replaceChildren();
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
      if (location.protocol !== 'file:') {
        const paths = new Set(Object.values(this.room.clips).flatMap(clip => [
          ...(clip.src ? [clip.src] : clip.sources ? [this.chooseSource(clip)] : []),
          ...(clip.soundCues ?? []).flatMap(cue => cue.src ? [cue.src] : []),
        ]));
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
      if (this.room.music) {
        this.audio.src = this.room.music;
        this.audio.play().catch(() => {});
      }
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
      this.frame = requestAnimationFrame(this.tick);
      await this.go(this.room.initial);
    } catch (error) {
      if (revision === this.revision) {
        this.loader.abort();
        this.fail(error);
      }
    }
  }

  chooseSource(clip) {
    const probe = document.createElement('video');
    const source = clip.sources.find(item => probe.canPlayType(item.type));
    if (!source) throw new Error('この端末で再生できる動画形式がありません');
    return source.src;
  }

  async makeTrack(layer, clipId, signal, keepPlaying) {
    const clip = this.room.clips[clipId];
    if (!clip) throw new Error('未登録の動画 ' + clipId);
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
    } else {
      node = document.createElement(clip.kind === 'image' ? 'img' : 'video');
      node.className = 'scene-media';
      const path = clip.src ?? this.chooseSource(clip);
      if (node instanceof HTMLVideoElement) {
        node.playsInline = true;
        node.muted = !this.room.videoSound;
        node.preload = 'auto';
        node.loop = Boolean(clip.loop);
      }
      node.src = this.resources.get(path) ?? path;
    }
    const track = { clipId, clip, node, time: 0, finished: false, playedCues: new Set() };
    node.dataset.kind = clip.kind ?? 'video';
    node.style.zIndex = this.room.layers.find(item => item.id === layer).z;
    node.style.opacity = '0';
    // 将来の合成は、このトラック用ラッパー／描画アダプターを拡張する。
    this.root.prepend(node);
    signal.addEventListener('abort', () => this.releaseTrack(track), { once: true });
    if (!clip.placeholder) await this.firstFrame(node, signal, keepPlaying);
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
          } else done();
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
    if (name === '$next') {
      const next = this.room.next;
      this.stop();
      this.onNext(next);
      return;
    }
    if (!this.active) return;
    this.transaction?.abort();
    const transaction = new AbortController();
    this.transaction = transaction;
    const revision = ++this.revision;
    const state = this.room.states[name];
    this.destination = name;
    this.busy = true;
    this.pending = null;
    // 予約取消後は、元のループ設定を復元する。
    for (const track of this.tracks.values()) {
      if (track.node instanceof HTMLVideoElement) {
        track.node.loop = Boolean(track.clip.loop);
        if (track.clip.loop && track.node.ended) track.node.play().catch(error => this.fail(error));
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
      for (const [layer, track] of changes) {
        const previous = this.tracks.get(layer);
        if (previous) this.releaseTrack(previous);
        this.tracks.delete(layer);
        if (track) {
          this.tracks.set(layer, track);
          track.node.style.opacity = '';
          if (track.node instanceof HTMLVideoElement) {
            track.node.addEventListener('ended', () => this.boundary(layer, track));
            if (track.node.paused) track.node.play().catch(error => this.fail(error));
          }
        }
      }
      // アクティブなトラックは次のトランザクションのabortで破棄しない。
      this.transaction = null;
      this.state = name;
      this.destination = null;
      this.root.dataset.state = name;
      this.busy = false;
      if (state.sound) {
        this.effect.src = state.sound;
        this.effect.play().catch(() => {});
      }
      this.drawTargets();
      this.drawDebug();
    } catch (error) {
      transaction.abort();
      if (revision === this.revision && error.name !== 'AbortError') this.fail(error);
    }
  }

  boundary(id, track) {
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
      const next = this.room.states[this.state]?.ended?.[id];
      if (next) this.go(next);
    }
  }

  tap(id) {
    if (this.busy && this.room.states[this.state]?.lockDuringTransition) return;
    const route = this.room.states[this.state]?.taps?.[id];
    if (!route) return;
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
      if (this.busy && (route.afterLoop || this.destination === route.to)) continue;
      const config = this.room.targets[id];
      const [x, y, width, height] = config.rect;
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
      const mode = track.clip.kind === 'image' ? '静止画' : track.clip.loop ? 'ループ' : '1回';
      return `${id} / ${track.clip.label} / ${mode} / ${time.toFixed(1)}秒 / 長さ ${duration ?? '静止画'}`;
    });
    const targets = Object.keys(this.room.states[this.state]?.taps ?? {}).map(id =>
      `${id} 判定 [${this.room.targets[id].rect.join(', ')}]`);
    this.debugOutput.textContent = [
      `${this.id} / ${this.state ?? '準備中'}`,
      this.busy ? '切り替え準備中' : this.pending ? `切り替え予約 ${this.pending.layer} → ${this.pending.to}` : '予約なし',
      ...tracks, ...targets, this.point && `座標 ${this.point.join(', ')}`,
      this.cueLog,
    ].filter(Boolean).join('\n');
  }

  playCues(track, time) {
    for (const [index, cue] of (track.clip.soundCues ?? []).entries()) {
      if (track.playedCues.has(index) || time < cue.time) continue;
      track.playedCues.add(index);
      this.cueLog = `効果音合図 ${cue.label ?? track.clipId} / ${cue.time}秒 / ${cue.src ? '音声設定あり' : '音声未設定'}`;
      this.root.dispatchEvent(new CustomEvent('scene-sound-cue', {
        detail: { clipId: track.clipId, ...cue },
      }));
      if (cue.src) {
        this.effect.src = this.resources.get(cue.src) ?? cue.src;
        this.effect.play().catch(() => {});
      }
    }
  }

  fail(error) {
    if (!this.active) return;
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
    if (track.node instanceof HTMLVideoElement) {
      track.node.pause();
      track.node.removeAttribute('src');
      track.node.load();
    }
    track.node.remove();
  }

  stop() {
    this.active = false;
    this.revision += 1;
    this.loader?.abort();
    this.transaction?.abort();
    this.transaction = null;
    cancelAnimationFrame(this.frame);
    for (const track of this.tracks.values()) this.releaseTrack(track);
    this.tracks.clear();
    for (const source of this.resources.values()) URL.revokeObjectURL(source);
    this.resources.clear();
    this.audio.pause();
    this.effect.pause();
    this.pending = null;
    this.state = null;
    this.destination = null;
    this.point = null;
    this.cueLog = null;
    this.root.hidden = true;
  }
}
