// 新しいステージだけが使う進行管理。既存ROOMのLayerPlayerの進行には介入しない。
class AdventurePlayer extends LayerPlayer {
  constructor(...args) {
    super(...args);
    this.actionJobs = new Map();
    this.actionLocks = new Set();
    this.variables = {};
    this.fallbackUsed = new Set();
    this.lifeVersion = 0;
    this.detachControls();
  }

  async start(id, callbacks = {}) {
    this.stop();
    this.variables = { ...ROOMS[id].variables };
    this.fallbackUsed.clear();
    this.exitRequested = false;
    if (!Object.hasOwn(callbacks, 'resources')) {
      this.localBank ??= new RoomPreloader();
      await this.localBank.load(id);
      callbacks = { ...callbacks, resources: this.localBank.resources };
    }
    await super.start(id, callbacks);
    this.root.classList.add('adventure-scene');
    if (this.active && !this.preparing) this.attachControls();
  }

  prepareSound() {
    // 仮表示中のMP4を音声ファイルとして取得しない。BGM・SEは既存の管理を使う。
    return this.sound.prepare((this.audioVideos ?? []).filter(path => this.resources.get(path)));
  }

  async makeTrack(layer, clipId, signal, keepPlaying) {
    const clip = this.room.clips[clipId];
    if (!clip) throw new Error('未登録の素材: ' + clipId);
    if (this.resourceLoader) await this.ensureClip(clip, signal);
    const fallback = () => {
      this.fallbackUsed.add(clipId);
      return super.makeTrack(layer, clipId, signal, keepPlaying, {
        ...clip, ...clip.fallback, src: undefined, sources: undefined,
        chromaKey: undefined, audio: { enabled: false },
      });
    };
    const source = clip.src ?? (clip.sources ? this.chooseSource(clip) : null);
    if (clip.fallback && (!this.resources.get(source) || this.fallbackUsed.has(clipId))) return fallback();
    try { return await super.makeTrack(layer, clipId, signal, keepPlaying); }
    catch (error) {
      if (!clip.fallback || signal.aborted || error.name === 'AbortError') throw error;
      return fallback();
    }
  }

  matches(conditions = {}) {
    return Object.entries(conditions).every(([name, value]) => this.variables[name] === value);
  }

  resolveDestination(destination) {
    if (typeof destination === 'string') return destination;
    if (!destination) throw new Error('移行先が指定されていません');
    if (destination.set) Object.assign(this.variables, destination.set);
    if (destination.to) return this.resolveDestination(destination.to);
    if (destination.by) return this.resolveDestination(destination.choices[this.variables[destination.by]]);
    return this.resolveDestination(this.matches(destination.when) ? destination.yes : destination.no);
  }

  async go(destination) {
    if (!this.active || this.preparing) return;
    const name = this.resolveDestination(destination);
    if (name !== '$next') {
      const state = this.room.states[name];
      if (!state) throw new Error('未登録の進行状態: ' + name);
      if (state.terminal) this.exitRequested = true;
      for (const layer of Object.keys(state.layers ?? {})) this.actionJobs.get(layer)?.abort();
    }
    await super.go(name);
    if (!this.active) return;
    this.drawTargets();
    this.tryAutoExit();
  }

  routes() {
    if (!this.active || this.preparing || this.exitRequested) return {};
    const routes = {};
    for (const [name, action] of Object.entries(this.room.actions ?? {})) {
      // 個別レイヤーへの切り替えが完了するまでは、その小物を操作しない（任意指定）。
      if (action.requiresTrack && !this.tracks.has(action.layer)) continue;
      if (this.matches(action.when) && !this.variables[action.done] && !this.actionLocks.has(name)) routes[action.target] = { action: name };
    }
    if (!this.busy) {
      for (const [target, route] of Object.entries(this.room.states[this.state]?.taps ?? {})) {
        if (this.matches(route.when)) routes[target] = route;
      }
    }
    return routes;
  }

  tap(target) {
    const route = this.routes()[target];
    if (!route) return;
    if (!route.action) { this.go(route.to); return; }
    const name = route.action, action = this.room.actions[name];
    this.actionLocks.add(name);
    this.drawTargets();
    this.replaceLayers({ [action.layer]: action.clip }, name).then(ok => {
      if (!ok) this.actionLocks.delete(name);
      this.drawTargets();
    });
  }

  async replaceLayers(layers, actionName = null) {
    const controller = new AbortController(), life = this.lifeVersion;
    for (const layer of Object.keys(layers)) {
      this.actionJobs.get(layer)?.abort();
      this.actionJobs.set(layer, controller);
    }
    try {
      const changes = await Promise.all(Object.entries(layers).map(async ([layer, clip]) => {
        const track = clip === null ? null : await this.makeTrack(layer, clip, controller.signal, false);
        if (track && actionName) track.actionName = actionName;
        return [layer, track];
      }));
      if (!this.active || life !== this.lifeVersion || controller.signal.aborted) { controller.abort(); return false; }
      await this.present(changes, controller.signal);
      return true;
    } catch (error) {
      controller.abort();
      if (life === this.lifeVersion && this.active && error.name !== 'AbortError') this.fail(error);
      return false;
    } finally {
      for (const layer of Object.keys(layers)) if (this.actionJobs.get(layer) === controller) this.actionJobs.delete(layer);
    }
  }

  boundary(layer, track) {
    if (!this.active || this.preparing || this.tracks.get(layer) !== track) return;
    if (!track.actionName) { super.boundary(layer, track); return; }
    if (track.actionComplete) return;
    track.actionComplete = true;
    const duration = track.node instanceof HTMLVideoElement ? track.node.duration : track.clip.duration;
    this.playCues(track, duration);
    track.finished = true;
    track.time = duration;
    if (track.node instanceof HTMLVideoElement) track.node.pause();
    track.renderer?.draw();
    this.sound?.stopClip(track);
    const action = this.room.actions[track.actionName];
    this.variables[action.done] = true;
    this.actionLocks.delete(track.actionName);
    // 表示トラックを残すので、本動画も仮動画も最終位置から戻らない。
    this.drawTargets();
    this.drawDebug();
    this.tryAutoExit();
  }

  playCues(track, time) {
    super.playCues(track, time);
    if (track.clip.placeholder && track.clip.motionTo) {
      const from = track.clip.placeholder.rect, to = track.clip.motionTo;
      const progress = Math.max(0, Math.min(1, time / track.clip.duration));
      const rect = from.map((value, i) => value + (to[i] - value) * progress);
      Object.assign(track.node.style, {
        left: rect[0] / REFERENCE.width * 100 + '%', top: rect[1] / REFERENCE.height * 100 + '%',
        width: rect[2] / REFERENCE.width * 100 + '%', height: rect[3] / REFERENCE.height * 100 + '%',
      });
    }
    track.playedLayerCues ??= new Set();
    for (const [index, cue] of (track.clip.layerCues ?? []).entries()) {
      if (time < cue.time || track.playedLayerCues.has(index)) continue;
      track.playedLayerCues.add(index);
      this.replaceLayers({ [cue.hide]: null });
    }
  }

  tryAutoExit() {
    const rule = this.room.completion;
    if (!rule || !this.active || this.preparing || this.exitRequested || !this.matches(rule.when)) return;
    this.exitRequested = true;
    this.go(rule.to);
  }

  drawTargets() {
    if (!this.tapLayer) return;
    this.tapLayer.replaceChildren();
    for (const [id] of Object.entries(this.routes())) {
      const config = this.room.targets[id];
      if (config.followLayer && !this.tracks.has(config.followLayer)) continue;
      const [x, y, width, height] = config.followLayer ? MediaPlacement.targetRect(config, this.tracks) : config.rect;
      const button = document.createElement('button');
      button.className = 'scene-target';
      button.dataset.target = id;
      button.setAttribute('aria-label', config.label);
      Object.assign(button.style, {
        left: x / REFERENCE.width * 100 + '%', top: y / REFERENCE.height * 100 + '%',
        width: width / REFERENCE.width * 100 + '%', height: height / REFERENCE.height * 100 + '%',
        zIndex: config.priority ?? 0,
      });
      button.onclick = event => { event.stopPropagation(); this.tap(id); };
      this.tapLayer.append(button);
    }
  }

  drawDebug() {
    super.drawDebug();
    if (!this.active || !this.debug || !this.debugOutput) return;
    const variables = Object.entries(this.variables).map(([name, value]) => `${this.room.variableLabels?.[name] ?? name}: ${value}`);
    const targets = Object.keys(this.routes()).map(id => this.room.targets[id].label);
    const held = [...this.tracks.values()].filter(track => track.actionComplete).map(track => track.clip.label);
    this.debugOutput.textContent += '\n' + [
      ...variables, `操作可能: ${targets.join('・') || 'なし'}`,
      '再生状態: ' + [...this.tracks].map(([id, track]) => `${id}=${track.actionComplete ? '最終フレーム保持' : track.finished ? '再生終了' : track.clip.kind === 'image' || track.clip.still ? '静止表示' : '再生中'}`).join(' / '),
      ...Object.keys(this.routes()).map(id => `${this.room.targets[id].label} 判定 [${(this.room.targets[id].followLayer ? MediaPlacement.targetRect(this.room.targets[id], this.tracks) : this.room.targets[id].rect).join(', ')}]`),
      `独立再生中: ${[...this.actionLocks].join('・') || 'なし'}`,
      held.length && `最終フレーム保持: ${held.join('・')}`,
      this.fallbackUsed.size && `仮表示の素材: ${[...this.fallbackUsed].join('・')}`,
    ].filter(Boolean).join('\n');
  }

  cancelActions() {
    this.lifeVersion = (this.lifeVersion ?? 0) + 1;
    for (const controller of this.actionJobs?.values() ?? []) controller.abort();
    this.actionJobs?.clear();
    this.actionLocks?.clear();
  }

  attachControls() {
    document.addEventListener('visibilitychange', this.visibilityHandler);
    document.addEventListener('keydown', this.keyHandler);
  }

  detachControls() {
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.root.onclick = null;
    this.root.onpointerdown = null;
    this.tapLayer?.replaceChildren();
  }

  activate() { this.attachControls(); super.activate(); }

  deactivate() {
    this.cancelActions();
    this.detachControls();
    for (const track of this.tracks.values()) track.renderer?.release(false);
    super.deactivate();
  }
  stop() {
    this.cancelActions();
    this.detachControls();
    this.exitRequested = false;
    super.stop();
    this.root.classList.remove('adventure-scene');
  }
}
