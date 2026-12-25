// 地続きの区間だけ、START前に必要な動画をそろえる。未登録ROOMは読まない。
class RoomPreloader {
  constructor() {
    this.continuous = ['room1', 'room2', 'room1.5', 'room2+', 'room3'];
    this.resources = new Map();
    this.pending = new Map();
  }

  sequence(first) {
    const result = [], seen = new Set();
    let id = first;
    while (Object.hasOwn(ROOMS, id) && !seen.has(id)) {
      result.push(id);
      seen.add(id);
      const next = ROOMS[id].next;
      if (!this.continuous.includes(id) || !this.continuous.includes(next)) break;
      id = next;
    }
    return result;
  }

  source(clip) {
    if (clip.src) return clip.src;
    const probe = document.createElement('video');
    const source = clip.sources?.find(item => probe.canPlayType(item.type));
    if (!source) throw new Error('再生できる動画形式がありません');
    return source.src;
  }

  paths(id) {
    const room = ROOMS[id];
    return room.engine === 'layers'
      ? Object.values(room.clips).filter(clip => clip.src || clip.sources).map(clip => this.source(clip))
      : room.clips.map(clip => room.directory + clip.file);
  }

  async load(first, progress = () => {}) {
    const rooms = this.sequence(first);
    const paths = [...new Set(rooms.flatMap(id => this.paths(id)))];
    const optional = new Set(rooms.flatMap(id => ROOMS[id].engine === 'layers'
      ? Object.values(ROOMS[id].clips).filter(clip => clip.fallback && (clip.src || clip.sources)).map(clip => this.source(clip)) : []));
    let done = 0;
    progress(0, paths.length);
    await Promise.all(paths.map(async path => {
      if (!this.resources.has(path)) {
        if (!this.pending.has(path)) {
          const task = (async () => {
            if (location.protocol === 'file:') { this.resources.set(path, optional.has(path) ? null : path); return; }
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 120000);
            try {
              const response = await fetch(path, { signal: controller.signal });
              if (!response.ok) throw new Error('動画を読み込めません: ' + path);
              this.resources.set(path, URL.createObjectURL(await response.blob()));
            } catch (error) {
              if (!optional.has(path)) throw error;
              this.resources.set(path, null);
            } finally { clearTimeout(timer); }
          })();
          this.pending.set(path, task);
          task.finally(() => this.pending.delete(path)).catch(() => {});
        }
        await this.pending.get(path);
      }
      progress(++done, paths.length);
    }));
    return rooms;
  }
}
