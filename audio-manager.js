// 動画の表示・先読みと音声を分離する。全ROOMでAudioContextは1つだけ共有する。
class GameAudioManager {
  constructor() {
    this.context = null;
    this.scopes = new Set();
    this.volume = 1;
    this.unlock = this.unlock.bind(this);
    document.addEventListener('pointerdown', () => { if (this.context) this.unlock(); }, { capture: true });
    document.addEventListener('visibilitychange', () => {
      for (const scope of this.scopes) document.hidden ? scope.suspend() : scope.resume();
      if (!document.hidden && this.context) this.unlock();
    });
  }

  // STARTのイベント内でawaitを挟まずに呼ぶ。失敗しても映像の進行は止めない。
  unlock() {
    try {
      if (!this.context) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return Promise.resolve(false);
        this.context = new Context();
        this.output = this.context.createGain();
        this.output.gain.value = this.volume;
        this.output.connect(this.context.destination);
        const source = this.context.createBufferSource();
        source.buffer = this.context.createBuffer(1, 1, this.context.sampleRate);
        source.connect(this.output);
        source.onended = () => source.disconnect();
        source.start();
      }
      return this.context.resume().then(() => this.context.state === 'running').catch(() => false);
    } catch { return Promise.resolve(false); }
  }

  setMasterVolume(value) {
    this.volume = GameAudioManager.level(value);
    if (this.output) this.output.gain.value = this.volume;
  }

  static level(value = 1) {
    return Number.isFinite(Number(value)) ? Math.max(0, Math.min(1, Number(value))) : 1;
  }

  createScope(room, resolve = path => path) {
    const scope = new RoomAudio(this, room, resolve);
    this.scopes.add(scope);
    return scope;
  }

  get current() { return [...this.scopes].find(scope => scope.active && !scope.prepared) ?? null; }

  videoSettings(room, clip) {
    const defaults = room.audio?.video ?? {};
    const settings = clip.audio ?? {};
    return {
      enabled: !clip.still && (settings.enabled ?? defaults.enabled ?? room.videoSound ?? false),
      volume: settings.volume ?? defaults.volume ?? 1,
    };
  }
}

class RoomAudio {
  constructor(manager, room, resolve) {
    this.manager = manager;
    this.room = room;
    this.resolve = resolve;
    this.catalog = room.audio?.sounds ?? {};
    this.voices = new Map();
    this.bindings = new Map();
    this.buffers = new Map();
    this.controller = new AbortController();
    this.active = true;
    this.suspended = document.hidden;
    this.serial = 0;
    this.issue = '';
  }

  definition(value) {
    return typeof value === 'string' ? { src: value } : (value ?? {});
  }

  roomSounds() {
    const audio = this.room.audio ?? {};
    return [
      ['bgm', { loop: true, ...this.definition(audio.bgm ?? this.room.music) }],
      ...(audio.ambience ?? []).map((item, index) => {
        const sound = this.definition(item);
        return [sound.id ?? 'ambience:' + index, { loop: true, ...sound }];
      }),
    ];
  }

  paths(videos = []) {
    const clips = Array.isArray(this.room.clips) ? this.room.clips : Object.values(this.room.clips ?? {});
    const cues = clips.flatMap(clip => clip.soundCues ?? []);
    const states = Object.values(this.room.states ?? {});
    const values = [
      ...this.roomSounds().map(([, sound]) => sound), ...Object.values(this.catalog),
      ...cues.filter(cue => cue.src), ...states.map(state => state.sound),
      ...states.flatMap(state => (state.audio ?? []).filter(command => command.src)),
    ];
    return [...new Set([...values.map(value => this.definition(value).src), ...videos].filter(Boolean))];
  }

  async load(path) {
    if (!path || !this.active || !this.manager.context) return null;
    if (this.buffers.has(path)) return this.buffers.get(path);
    const task = (async () => {
      const request = new AbortController();
      const abort = () => request.abort();
      this.controller.signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 15000);
      try {
        const response = await fetch(this.resolve(path), { signal: request.signal });
        if (!response.ok) throw new Error(path);
        const data = await response.arrayBuffer();
        const buffer = await this.manager.context.decodeAudioData(data);
        return this.active ? buffer : null;
      } catch {
        if (this.active) this.issue = '音声を読み込めません: ' + path;
        return null;
      } finally {
        clearTimeout(timer);
        this.controller.signal.removeEventListener('abort', abort);
      }
    })();
    this.buffers.set(path, task);
    return task;
  }

  async prepare(videos = []) {
    await Promise.all(this.paths(videos).map(path => this.load(path)));
  }

  startRoom() {
    for (const [id, sound] of this.roomSounds()) this.play(id, sound);
  }

  play(id, definition, overrides = {}) {
    const sound = { ...this.definition(definition), ...overrides };
    if (!this.active || !sound.src) return null;
    id ??= 'sound:' + (++this.serial);
    this.stop(id);
    const voice = new GameAudioVoice(this, id, sound);
    this.voices.set(id, voice);
    voice.ready = this.load(sound.src).then(buffer => {
      if (!this.active || this.voices.get(id) !== voice || voice.state === 'stopped') return;
      if (!buffer) { voice.stop(); return; }
      voice.buffer = buffer;
      if (voice.wanted) voice.play();
    });
    return voice;
  }

  playSound(name, options = {}) {
    return this.play(options.id, this.catalog[name], options);
  }

  pause(id) {
    const voice = this.voices.get(id);
    if (voice?.video) voice.manualPaused = true;
    voice?.pause();
  }
  resumeSound(id) {
    const voice = this.voices.get(id);
    if (voice?.video) {
      voice.manualPaused = false;
      voice.binding.sync(true);
    } else voice?.play();
  }
  stop(id) { this.voices.get(id)?.stop(); }
  setVolume(id, value) { this.voices.get(id)?.setVolume(value); }
  setLoop(id, value) { this.voices.get(id)?.setLoop(value); }

  enterState(state) {
    if (state.retryOnTap) this.stopAll();
    if (state.sound) this.play(undefined, state.sound);
    for (const command of state.audio ?? []) this.command(command);
  }

  command(command, defaults = {}) {
    const id = command.id;
    switch (command.action ?? 'play') {
      case 'stop': this.stop(id); break;
      case 'pause': this.pause(id); break;
      case 'resume': this.resumeSound(id); break;
      case 'volume': this.setVolume(id, command.volume); break;
      case 'loop': this.setLoop(id, command.loop); break;
      case 'play': {
        const options = { ...defaults, ...command };
        if (command.sound && !command.src) delete options.src;
        return this.play(id, command.sound ? this.catalog[command.sound] : command, options);
      }
    }
    return null;
  }

  cues(track, time, notify) {
    const cues = track.clip.soundCues ?? [];
    track.playedCues ??= new Set();
    track.audioOwner ??= 'clip:' + (++this.serial);
    if (time < (track.lastCueTime ?? 0) - 0.05) {
      for (const [index, cue] of cues.entries()) if (cue.repeat === 'loop') track.playedCues.delete(index);
    }
    track.lastCueTime = time;
    for (const [index, cue] of cues.entries()) {
      if (track.playedCues.has(index) || !(time >= cue.time)) continue;
      track.playedCues.add(index);
      notify?.(cue);
      const voice = this.command(cue);
      if (voice && cue.stopOnClipEnd) voice.owner = track.audioOwner;
    }
  }

  stopClip(track) {
    if (!track?.audioOwner) return;
    for (const voice of [...this.voices.values()]) if (voice.owner === track.audioOwner) voice.stop();
  }

  attachVideo(video, clip, path) {
    this.detachVideo(video);
    video.muted = true;
    const settings = this.manager.videoSettings(this.room, clip);
    if (!settings.enabled) return null;
    const binding = new VideoAudioBinding(this, video, path, settings);
    this.bindings.set(video, binding);
    return binding;
  }

  detachVideo(video) {
    this.bindings.get(video)?.dispose();
    this.bindings.delete(video);
  }

  suspend() {
    this.suspended = true;
    for (const voice of this.voices.values()) voice.pause(true);
  }

  resume() {
    this.suspended = false;
    for (const voice of this.voices.values()) if (!voice.video && voice.wanted) voice.play();
    for (const binding of this.bindings.values()) binding.sync(true);
  }

  stopAll() {
    for (const binding of [...this.bindings.values()]) binding.dispose();
    this.bindings.clear();
    for (const voice of [...this.voices.values()]) voice.stop();
  }

  stopScope() {
    this.active = false;
    this.controller.abort();
    this.stopAll();
    this.buffers.clear();
    this.manager.scopes.delete(this);
  }

  summary() {
    return `音声 ${this.manager.context?.state ?? '未初期化'} / 再生 ${[...this.voices.values()].filter(v => v.state === 'playing').length}` +
      (this.issue ? '\n' + this.issue : '');
  }
}

class GameAudioVoice {
  constructor(scope, id, sound) {
    this.scope = scope;
    this.id = id;
    this.volume = GameAudioManager.level(sound.volume);
    this.loop = Boolean(sound.loop);
    this.rate = 1;
    this.offset = 0;
    this.wanted = true;
    this.state = 'loading';
  }

  position() {
    const time = this.offset + (this.state === 'playing' ? (this.scope.manager.context.currentTime - this.started) * this.rate : 0);
    const duration = this.loopEnd || this.buffer?.duration;
    return duration ? this.loop ? time % duration : Math.min(time, duration) : time;
  }

  play() {
    if (this.state === 'stopped') return;
    this.wanted = true;
    if (!this.buffer || this.scope.suspended || this.state === 'playing') return;
    const context = this.scope.manager.context;
    this.gain ??= context.createGain();
    this.gain.gain.value = this.volume;
    this.gain.connect(this.scope.manager.output);
    this.source = context.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.loop = this.loop;
    this.source.loopEnd = this.loopEnd || 0;
    this.source.playbackRate.value = this.rate;
    this.source.connect(this.gain);
    this.offset = this.loop ? this.offset % (this.loopEnd || this.buffer.duration) : Math.min(this.offset, this.buffer.duration);
    this.started = context.currentTime;
    this.state = 'playing';
    const source = this.source;
    source.onended = () => {
      if (this.source === source && this.state === 'playing' && !this.loop) {
        if (this.video) this.pause(true);
        else this.stop();
      }
    };
    source.start(0, this.offset);
  }

  pause(preserveIntent = false) {
    if (!preserveIntent) this.wanted = false;
    if (this.state === 'stopped') return;
    this.offset = this.position();
    this.state = 'paused';
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    this.gain?.disconnect();
  }

  seek(time, rate = this.rate) {
    const wanted = this.wanted;
    this.pause(true);
    this.offset = Math.max(0, time);
    this.rate = rate;
    if (wanted) this.play();
  }

  setVolume(value) {
    this.volume = GameAudioManager.level(value);
    if (this.gain) this.gain.gain.value = this.volume;
  }

  setLoop(value) {
    this.loop = Boolean(value);
    if (this.source) this.source.loop = this.loop;
  }

  stop() {
    this.pause();
    this.state = 'stopped';
    this.buffer = null;
    if (this.scope.voices.get(this.id) === this) this.scope.voices.delete(this.id);
  }
}

class VideoAudioBinding {
  constructor(scope, video, path, settings) {
    this.scope = scope;
    this.video = video;
    this.voice = scope.play('video:' + (++scope.serial), { src: path, volume: settings.volume });
    this.sync = this.sync.bind(this);
    this.events = ['playing', 'pause', 'ended', 'seeking', 'seeked', 'ratechange', 'timeupdate'];
    for (const type of this.events) video.addEventListener(type, this.sync);
    if (this.voice) {
      this.voice.video = true;
      this.voice.binding = this;
      this.voice.pause();
      this.voice.ready.then(() => this.sync(true));
    }
  }

  sync(force = false) {
    const voice = this.voice, video = this.video;
    if (!voice || voice.state === 'stopped') return;
    if (voice.manualPaused || video.paused || video.ended || video.seeking || this.scope.suspended) { voice.pause(); return; }
    voice.setLoop(video.loop);
    voice.loopEnd = Number.isFinite(video.duration) ? Math.min(video.duration, voice.buffer?.duration ?? video.duration) : 0;
    const changedRate = voice.rate !== video.playbackRate;
    if (force === true || voice.state !== 'playing' || changedRate || Math.abs(voice.position() - video.currentTime) > 0.12) {
      voice.wanted = true;
      voice.seek(video.currentTime, video.playbackRate);
    }
  }

  dispose() {
    for (const type of this.events) this.video.removeEventListener(type, this.sync);
    this.voice?.stop();
    this.scope.bindings.delete(this.video);
  }
}
