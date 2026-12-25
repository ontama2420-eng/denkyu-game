// ロード区間では初期素材だけを取得し、後続動画は必要になった時に取得する。
class StageMediaCache {
  constructor(resources = new Map()) { this.resources=resources;this.pending=new Map(); }
  path(clip) { return clip.src ?? clip.sources?.find(s=>document.createElement('video').canPlayType(s.type))?.src; }
  initialClips(room) {
    return room.engine==='layers' ? Object.values(room.states[room.initial].layers??{}).filter(Boolean).map(id=>room.clips[id]) : [{src:room.directory+room.clips[0].file}];
  }
  initialPaths(room) { return this.initialClips(room).map(c=>this.path(c)).filter(Boolean); }
  async prepareInitial(room,signal) { await Promise.all(this.initialClips(room).map(c=>this.path(c)?this.get(this.path(c),{optional:!!c.fallback,signal}):null)); }
  async get(path,{optional=false,signal}={}) {
    if (signal?.aborted) throw new DOMException('中止しました','AbortError');
    if(this.resources.has(path)){const value=this.resources.get(path);if(value===null&&!optional)throw Error('素材を読み込めません: '+path);return value;}
    let entry=this.pending.get(path);
    if(entry?.controller.signal.aborted){this.pending.delete(path);entry=null;}
    if(!entry){
      const controller=new AbortController();entry={controller,users:new Set()};
      entry.promise=(async()=>{const timer=setTimeout(()=>controller.abort(),60000);try{const response=await fetch(path,{signal:controller.signal});if(!response.ok)throw Error('素材を読み込めません: '+path);const blob=await response.blob();if(controller.signal.aborted)throw new DOMException('中止しました','AbortError');const url=URL.createObjectURL(blob);this.resources.set(path,url);return url;}finally{clearTimeout(timer);if(this.pending.get(path)===entry)this.pending.delete(path);}})();
      entry.promise.catch(()=>{});this.pending.set(path,entry);
    }
    const user={};entry.users.add(user);let abort;
    const cancelled=new Promise((_,reject)=>{abort=()=>{entry.users.delete(user);if(!entry.users.size)entry.controller.abort();reject(new DOMException('中止しました','AbortError'));};signal?.addEventListener('abort',abort,{once:true});});
    try{return await Promise.race([entry.promise,cancelled]);}
    catch(error){if(optional&&!signal?.aborted){this.resources.set(path,null);return null;}throw error;}
    finally{signal?.removeEventListener('abort',abort);entry.users.delete(user);}
  }
  releaseExcept(keep = new Set()) {
    for(const [path,url]of this.resources){if(keep.has(path))continue;if(typeof url==='string'&&url.startsWith('blob:'))URL.revokeObjectURL(url);this.resources.delete(path);}
  }
}
