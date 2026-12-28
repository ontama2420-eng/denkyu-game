// ROOM2+の発見終了時に重い準備を残さない。次画面の素材をSTART前に用意する。
class Room2PlusPlayer extends AdventurePlayer {
  constructor(...args){super(...args);this.nextFrames=new Map();}
  async start(id,callbacks={}){
    const prewarm=Boolean(callbacks.prewarm);
    await super.start(id,{...callbacks,prewarm:true});
    if(!this.active||!this.preparedChanges)return;
    const life=this.lifeVersion;
    try{
      await this.prepareNextFrames();
      if(!this.active||life!==this.lifeVersion)return;
      if(!prewarm){this.activate();callbacks.ready?.();}
    }catch(error){
      if(!this.active||life!==this.lifeVersion||error.name==='AbortError')return;
      this.clearNextFrames();this.prepareError=error;
      if(!prewarm){this.preparing=false;this.root.classList.remove('is-preparing');this.root.style.opacity='';}
      this.fail(error);if(prewarm)throw error;
    }
  }
  async prepareNextFrames(){
    const job={controller:new AbortController(),building:true,life:this.lifeVersion};this.nextFrameJob=job;
    try{
      // 短いMP4の静止面を先に作り、最後に待機動画を準備する。並行デコードの集中を避ける。
      const entries=Object.entries(this.room.states.idleBare.layers).filter(([,id])=>id!==null);
      entries.sort((a,b)=>Number(!this.room.clips[a[1]].still)-Number(!this.room.clips[b[1]].still));
      for(const [layer,id]of entries){
        if(!this.active||this.lifeVersion!==job.life||job.controller.signal.aborted)throw new DOMException('準備を中止','AbortError');
        const track=await super.makeTrack(layer,id,job.controller.signal,false);
        if(track.clip.still&&!track.clip.placeholder)this.freezePreparedStill(track);
        if(!this.active||this.lifeVersion!==job.life||job.controller.signal.aborted){this.releaseTrack(track);throw new DOMException('準備を中止','AbortError');}
        track.room2PlusPrimed=true;
        this.nextFrames.set(layer+'|'+id,track);
      }
    }catch(error){job.controller.abort();throw error;}finally{job.building=false;}
  }
  freezePreparedStill(track){
    const video=track.node;if(!(video instanceof HTMLVideoElement))return;
    let frame=track.display;
    if(frame===video){
      frame=document.createElement('canvas');frame.width=video.videoWidth;frame.height=video.videoHeight;
      frame.className='scene-media';frame.style.cssText=video.style.cssText;
      const ctx=frame.getContext('2d',{alpha:false});if(!ctx)throw Error('背景の初期フレームを準備できません');
      ctx.drawImage(video,0,0);this.hosts.get(track.layer).append(frame);
    }
    // 静止面ができたら元videoのデコーダーを解放する。発見再生中に小物は再生しない。
    video.pause();video.removeAttribute('src');video.load();video.remove();
    frame.dataset.clip=track.clipId;frame.dataset.kind='image';frame.style.opacity='0';
    track.node=frame;track.display=frame;track.finished=true;track.preparedStill=true;track.time=0;
  }
  async makeTrack(layer,id,signal,keepPlaying){
    const key=layer+'|'+id,cached=this.nextFrames?.get(key);
    if(cached){
      this.nextFrames.delete(key);
      const valid=!cached.released&&(!(cached.node instanceof HTMLVideoElement)||(cached.node.readyState>=2&&!cached.node.seeking&&!cached.node.error));
      if(valid){
        if(signal.aborted){this.releaseTrack(cached);throw new DOMException('切り替えを中止','AbortError');}
        signal.addEventListener('abort',()=>this.releaseTrack(cached),{once:true});
        if(!this.nextFrames.size)this.nextFrameJob=null;
        return cached;
      }
      this.releaseTrack(cached);
    }
    return super.makeTrack(layer,id,signal,keepPlaying);
  }
  present(changes,signal){
    const primed=this.destination==='idleBare'&&this.tracks.get('bulb')?.clipId==='discover'&&changes.every(([,track])=>!track||track.room2PlusPrimed);
    if(!primed)return super.present(changes,signal);
    return new Promise((resolve,reject)=>{
      let frame;
      const aborted=()=>{cancelAnimationFrame(frame);reject(new DOMException('切り替えを中止','AbortError'));};
      if(signal.aborted){aborted();return;}signal.addEventListener('abort',aborted,{once:true});
      frame=requestAnimationFrame(()=>{
        signal.removeEventListener('abort',aborted);if(signal.aborted){aborted();return;}
        try{
          // この切り替えは旧動画を同じ面で直ちに置換するため、旧面の再転送は不要。
          // bind内の描画で新フレームが確定する。直後に同じ画像を再転送しない。
          for(const [layer,track]of changes)if(track?.keyed)this.prepareKeyed(layer,track);
          for(const [layer,track]of changes)this.showTrack(layer,track);
          resolve();
        }catch(error){reject(error);}
      });
    });
  }
  showTrack(layer,track){
    super.showTrack(layer,track);
    if(track&&(layer==='bulb'||layer==='exit'))this.background2BehindActor=Boolean(track.clip.background2BehindActor);
    const order=this.room.background2Order,host=this.hosts.get('background2');
    if(order&&host)host.style.zIndex=String(this.background2BehindActor?order.carrying:order.normal);
  }
  clearNextFrames(){
    // 受け渡し済みのトラックまでabortしない。表示中の資源は親クラスが解放する。
    if(this.nextFrameJob?.building)this.nextFrameJob.controller.abort();
    this.nextFrameJob=null;
    for(const track of this.nextFrames?.values()??[])this.releaseTrack(track);
    this.nextFrames?.clear();
  }
  deactivate(){this.clearNextFrames();super.deactivate();}
  stop(){this.clearNextFrames();super.stop();this.background2BehindActor=false;}
}
