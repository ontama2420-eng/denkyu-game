// ROOM4以降の接続用。ゲーム進行自体は登録しない。
const LOADING_TRANSITIONS = {
  minimumMs: 2000, timeoutMs: 60000,
  routes: ['room3:room4','room4:room5','room5:room6','room6:room7'],
  // 例: { kind:'video', src:'assets/loading/ロード.mp4' } または { kind:'image', src:'assets/loading/ロード.png' }
  animation: null,
};
class LoadingTransition {
  constructor(stage,config=LOADING_TRANSITIONS){
    this.config=config;this.version=0;this.timers=new Set();this.root=document.createElement('section');this.root.className='loading-panel';this.root.hidden=true;this.root.setAttribute('role','status');this.root.setAttribute('aria-live','polite');
    this.root.innerHTML='<div class="loading-visual"><span class="loading-bulb" aria-hidden="true">✦</span></div><h2>つぎの部屋を準備しています</h2><p class="loading-message">少しお待ちください</p><div class="loading-actions" hidden><button class="loading-retry" type="button">もう一度試す</button><button class="loading-cancel" type="button">タイトルへ</button></div>';
    this.visibilityHandler=()=>{if(!(this.animation instanceof HTMLVideoElement))return;if(document.hidden)this.animation.pause();else if(!this.root.hidden)this.animation.play().catch(()=>this.removeAnimation());};document.addEventListener('visibilitychange',this.visibilityHandler);
    stage.append(this.root);this.visual=this.root.querySelector('.loading-visual');this.message=this.root.querySelector('.loading-message');this.actions=this.root.querySelector('.loading-actions');
  }
  handles(from,to){return this.config.routes.includes(from+':'+to);}
  cancel(){this.version++;this.controller?.abort();for(const timer of this.timers)clearTimeout(timer);this.timers.clear();this.removeAnimation();this.root.hidden=true;this.root.dataset.state='idle';this.root.querySelector('.loading-retry').onclick=null;this.root.querySelector('.loading-cancel').onclick=null;}
  removeAnimation(){if(this.animation instanceof HTMLVideoElement){this.animation.pause();this.animation.removeAttribute('src');this.animation.load();}if(this.animation)this.animation.onerror=null;this.animation?.remove();this.animation=null;this.visual.querySelector('.loading-bulb').hidden=false;}
  showAnimation(){const c=this.config.animation;if(!c?.src)return;const node=document.createElement(c.kind==='image'?'img':'video');this.animation=node;node.className='loading-custom';node.onerror=()=>{if(this.animation===node)this.removeAnimation()};if(node instanceof HTMLVideoElement){node.muted=true;node.playsInline=true;node.loop=true;}node.src=c.src;this.visual.append(node);this.visual.querySelector('.loading-bulb').hidden=true;if(node instanceof HTMLVideoElement)node.play().catch(()=>{if(this.animation===node)this.removeAnimation()});}
  dispose(){this.cancel();document.removeEventListener('visibilitychange',this.visibilityHandler);this.root.remove();}
  async run(options){
    this.cancel();const version=this.version,controller=new AbortController();this.controller=controller;this.root.hidden=false;this.root.dataset.state='loading';this.root.setAttribute('aria-busy','true');this.actions.hidden=true;this.message.textContent='少しお待ちください';this.showAnimation();
    const delay=ms=>new Promise((resolve,reject)=>{const aborted=()=>{clearTimeout(id);this.timers.delete(id);reject(new DOMException('中止しました','AbortError'))};const id=setTimeout(()=>{this.timers.delete(id);controller.signal.removeEventListener('abort',aborted);resolve()},ms);this.timers.add(id);controller.signal.addEventListener('abort',aborted,{once:true});});
    let timeout;
    try{
      options.stopPrevious?.();
      const fail=new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(Error('読み込みに時間がかかっています。通信状態を確認して再試行してください。'))},this.config.timeoutMs);this.timers.add(timeout)});
      const prepare=Promise.resolve().then(()=>options.prepare(controller.signal));
      const ready=Promise.race([prepare,fail]).finally(()=>{clearTimeout(timeout);this.timers.delete(timeout)});
      const [result]=await Promise.all([ready,delay(this.config.minimumMs)]);
      if(version!==this.version||controller.signal.aborted)return false;
      if(document.hidden)await new Promise((resolve,reject)=>{const cleanup=()=>{document.removeEventListener('visibilitychange',visible);controller.signal.removeEventListener('abort',aborted)};const visible=()=>{if(!document.hidden){cleanup();resolve()}};const aborted=()=>{cleanup();reject(new DOMException('中止しました','AbortError'))};document.addEventListener('visibilitychange',visible);controller.signal.addEventListener('abort',aborted,{once:true});});
      if(version!==this.version||controller.signal.aborted)return false;
      await options.enter(result);
      if(version!==this.version)return false;
      this.root.hidden=true;this.root.dataset.state='complete';this.root.setAttribute('aria-busy','false');this.removeAnimation();return true;
    }catch(error){
      if(version!==this.version)return false;
      controller.abort();for(const timer of this.timers)clearTimeout(timer);this.timers.clear();this.root.dataset.state='error';this.root.setAttribute('aria-busy','false');this.message.textContent=error.name==='AbortError'?'読み込みを完了できませんでした。もう一度試してください。':error.message;this.actions.hidden=false;this.removeAnimation();
      this.root.querySelector('.loading-retry').onclick=()=>this.run(options);this.root.querySelector('.loading-cancel').onclick=()=>{this.cancel();options.onCancel?.()};return false;
    }
  }
}
