// ROOM5専用。ライト・小物・電球君を独立させ、共通プレイヤーは変更しない。
class Room5Player extends AdventurePlayer {
  constructor(...args){
    super(...args);const nativeVisibility=this.visibilityHandler;
    this.visibilityHandler=()=>{
      nativeVisibility();if(!this.active||this.preparing)return;
      this.root.classList.toggle('room5-paused',document.hidden);
      if(document.hidden){this.mask?.pause();for(const track of this.tracks.values())track.renderer?.release(false);}
      else{for(const track of this.tracks.values())if(track.renderer){track.renderer.bind(track.node,track.clip.chromaKey??{enabled:false});if(track.finished||track.clip.still)track.renderer.release(false);}this.mask?.resume();this.syncProps();}
    };
  }
  async start(id,callbacks={}){
    this.failed=false;
    if(!Object.hasOwn(callbacks,'resources')){const bank=this.resourceLoader??(this.localStageBank??=new StageMediaCache());callbacks={...callbacks,resources:bank.resources,resourceLoader:bank};}
    await super.start(id,callbacks);
    if(this.active){this.root.classList.add('room5-scene');this.root.classList.toggle('room5-paused',document.hidden);if(!this.preparing)this.warmAvailable();}
  }
  activate(){super.activate();this.root.classList.add('room5-scene');this.ensureMask();this.mask?.tick();this.syncProps();this.warmAvailable();}
  async go(destination){await super.go(destination);if(this.active){this.warmAvailable();this.drawTargets();}}
  ensureMask(){
    if(this.mask||!this.room?.lightMask||!this.hosts)return;
    const config=this.room.lightMask;LightMask.validate(config.data);
    this.mask=new LightMask(this.root,new Map(config.layers.map(id=>[id,this.hosts.get(id)])),config.data,(_points,css)=>{
      const beam=this.tracks.get('background')?.node.querySelector('.room5-beam');if(beam)beam.style.clipPath=css;
      this.syncProps();this.drawTargets();
    });
  }
  showTrack(layer,track){
    super.showTrack(layer,track);this.ensureMask();if(layer==='background'&&track)this.mask.follow(track);this.syncProps();
  }
  isLit(rect){return this.mask?LightMask.intersects(this.mask.polygon,rect):false;}
  movingLight(){return ['movingRight','movingLeft'].includes(this.variables.light)||this.actionLocks.has('background');}
  routes(){
    if(!this.active||this.preparing||this.failed||this.busy||this.exitRequested||this.state!=='playing')return {};
    const v=this.variables,policy=this.room.controls;
    if(policy.blockAllWhileLightMoves&&this.movingLight())return {};
    const routes={};
    if(!this.actionLocks.has('background')&&!policy.blockLampDuring.includes(v.bulb))routes.lamp={action:'light'};
    if(!policy.blockPropsDuring.includes(v.bulb)){
      if(v.notesCount<4&&v.notes==='idle'&&!this.actionLocks.has('notes')&&this.isLit(this.room.targets.notes.rect))routes.notes={action:'peel'};
      if(!v.tarzanUsed&&!this.actionLocks.has('rope')&&this.isLit(this.room.targets.rope.rect)){
        if(v.rope==='tied')routes.rope={action:'untie'};
        else if(v.rope==='untied'&&v.bulb==='floor'&&!this.actionLocks.has('bulb'))routes.rope={action:'tarzan'};
      }
    }
    if(!this.actionLocks.has('bulb')){
      if(v.bulb==='floor')routes.bulb={action:'wave'};
      else if(v.bulb==='top'&&!v.capTaken)routes.bulbTop={action:'takeCap'};
      else if(v.bulb==='holding')routes.bulbTop={action:'peek'};
    }
    return routes;
  }
  tap(target){
    const route=this.routes()[target];if(!route)return;const v=this.variables;
    if(route.action==='light'){this.changeLayer('background',v.light==='left'?'lightToRight':'lightToLeft',v.light==='left'?'movingRight':'movingLeft');}
    else if(route.action==='peel')this.changeLayer('notes','peel'+(v.notesCount+1),'peeling');
    else if(route.action==='untie')this.changeLayer('rope','ropeUntie','untying');
    else if(route.action==='tarzan'){v.rope='inUse';this.changeLayer('bulb','tarzan','tarzan',{rope:null});}
    else if(route.action==='wave')this.changeLayer('bulb','wave','waving');
    else if(route.action==='takeCap')this.changeLayer('bulb','takeCap','takingCap');
    else if(route.action==='peek')this.changeLayer('bulb','peek','peeking');
  }
  async changeLayer(layer,clipId,phase,extra={}){
    if(!this.active||this.preparing)return false;
    const life=this.lifeVersion,key=layer==='background'?'light':layer,previous=this.variables[key];
    this.variables[key]=phase;this.actionLocks.add(layer);this.drawTargets();this.drawDebug();this.warmFollowing(clipId);
    const ok=await this.replaceLayers({...extra,[layer]:clipId});
    if(!this.active||life!==this.lifeVersion)return false;
    if(!ok){this.variables[key]=previous;this.actionLocks.delete(layer);}
    else if(this.room.clips[clipId].loop||this.room.clips[clipId].kind==='image')this.actionLocks.delete(layer);
    this.syncProps();this.drawTargets();this.drawDebug();this.warmAvailable();this.tryClear();return ok;
  }
  conditions(){const v=this.variables;return {cap:v.capTaken,notes:v.notesCount===4,left:v.light==='left'&&v.direction==='left'&&!this.actionLocks.has('background')};}
  tryClear(){
    if(!this.active||this.preparing||this.failed||this.exitRequested)return false;
    const v=this.variables,c=this.conditions();
    if(!c.cap||!c.notes||!c.left){v.clear='notStarted';return false;}
    if(this.actionLocks.has('bulb')||!['holding','top'].includes(v.bulb)){v.clear='waiting';return false;}
    // 実行直前にも同じ3条件を確認し、一度だけ全操作を閉じる。
    const current=this.conditions();if(!Object.values(current).every(Boolean))return false;
    v.clear='jumping';v.bulb='jumping';this.exitRequested=true;this.drawTargets();this.go('jumping');return true;
  }
  boundary(layer,track){
    if(!this.active||this.preparing||this.failed||this.tracks.get(layer)!==track||track.room5Complete||track.clip.loop)return;
    track.room5Complete=true;track.finished=true;
    const duration=track.clip.placeholder?track.clip.duration:track.node.duration;track.time=duration;this.playCues(track,duration);
    if(track.node instanceof HTMLVideoElement)track.node.pause();track.maskFrameReady=track.renderer?.video===track.node;track.renderer?.draw();track.renderer?.release(false);this.sound?.stopClip(track);
    const clip=track.clipId,v=this.variables;
    if(layer==='background'){
      const side=clip==='lightToRight'?'right':'left';v.light=side;v.direction=side;
      this.changeLayer('background',side==='left'?'lightLeft':'lightRight',side);return;
    }
    if(layer==='notes'){
      v.notesCount=Number(clip.slice(4));v.notes='idle';
      if(this.room.notesHoldMode==='image')this.changeLayer('notes','notesStill'+v.notesCount,'idle');
      else{this.actionLocks.delete('notes');this.syncProps();this.drawTargets();this.tryClear();this.warmAvailable();}
      return;
    }
    if(layer==='rope'&&clip==='ropeUntie'){this.changeLayer('rope','ropeUntied','untied');return;}
    if(layer==='bulb'){
      if(clip==='enter'){v.bulb='floor';this.go('playing');}
      else if(clip==='wave')this.changeLayer('bulb','floorWait','floor');
      else if(clip==='tarzan'){
        v.position='top';v.tarzanUsed=true;v.rope='used';
        this.changeLayer('bulb','topWait','top',{rope:this.room.ropeAfterTarzan==='untied'?'ropeUntied':null});
      }else if(clip==='takeCap'){
        v.capTaken=true;v.capVisible=false;v.bulb='holding';this.actionLocks.delete('bulb');this.replaceLayers({cap:null});
        if(!this.tryClear())this.changeLayer('bulb','holdWait','holding');
      }else if(clip==='peek'){
        v.bulb='holding';this.actionLocks.delete('bulb');if(!this.tryClear())this.changeLayer('bulb','holdWait','holding');
      }else if(clip==='jump'){v.bulb='ended';v.clear='complete';this.go('$next');}
    }
    this.drawDebug();
  }
  playCues(track,time){
    super.playCues(track,time);
    if(track.clipId==='takeCap'){
      const cue=track.clip.layerCues?.find(c=>c.hide==='cap');if(cue&&time>=cue.time)this.variables.capVisible=false;
      const held=track.node.querySelector?.('.room5-held-cap');if(held)held.hidden=!cue||time<cue.time;
    }
    const art=track.clip.room5Visual;
    if(track.clip.placeholder&&art?.type==='notes'&&art.peeling){
      const sheet=track.node.querySelector('.room5-peel');if(sheet){const progress=Math.min(1,time/track.clip.duration);if(art.count===4&&progress===1)track.node.querySelector('.room5-note-stack').style.opacity='0';sheet.style.left=(14+54*progress)+'%';sheet.style.top=(10+65*progress)+'%';sheet.style.transform='rotate('+Math.round(160*progress)+'deg) scale('+(1-.6*progress)+')';}
    }
  }
  syncProps(){
    if(!this.mask||!this.room?.lightMask)return;
    for(const id of this.room.lightMask.layers){
      const track=this.tracks.get(id);if(!track)continue;
      const ranges=this.room.lightMask.ranges[id]??[[0,0,2728,2048]],visible=!document.hidden&&ranges.some(rect=>this.isLit(rect));
      track.maskVisible=visible;
      if(track.renderer){
        if(!visible&&track.renderer.inUse)track.renderer.release(false);
        else if(visible&&!track.renderer.inUse&&!(track.finished&&track.maskFrameReady)){track.renderer.bind(track.node,track.clip.chromaKey??{enabled:false});if(track.finished||track.clip.still){track.maskFrameReady=true;track.renderer.release(false);}}
      }
      // 動作中の小物は暗い間も終了まで進める。停止済みの最終フレームを再生し直さない。
      if(track.node instanceof HTMLVideoElement&&track.clip.loop&&!track.finished){if(!visible)track.node.pause();else if(track.node.paused)this.playTrack(id,track);}
    }
  }
  drawTargets(){
    if(!this.tapLayer)return;this.tapLayer.replaceChildren();
    for(const id of Object.keys(this.routes())){
      const config=this.room.targets[id],rect=config.rect,button=document.createElement('button');button.className='scene-target';button.dataset.target=id;button.setAttribute('aria-label',config.label);
      Object.assign(button.style,{left:rect[0]/2728*100+'%',top:rect[1]/2048*100+'%',width:rect[2]/2728*100+'%',height:rect[3]/2048*100+'%',zIndex:config.priority??0});
      if(config.masked){const css=LightMask.css(this.mask.polygon,rect);button.style.clipPath=css;button.style.webkitClipPath=css;}
      button.onclick=event=>{
        event.stopPropagation();
        if(config.masked&&event.detail!==0){const b=this.root.getBoundingClientRect(),x=(event.clientX-b.left)*2728/b.width,y=(event.clientY-b.top)*2048/b.height;if(!this.mask.contains(x,y))return;}
        this.tap(id);
      };this.tapLayer.append(button);
    }
  }
  warmFollowing(clip){
    const ids={enter:['floorWait','lightToRight'],wave:['floorWait'],tarzan:['topWait','ropeUntied'],takeCap:['holdWait','jump'],peek:['holdWait','jump'],lightToRight:['lightRight'],lightToLeft:['lightLeft'],ropeUntie:['ropeUntied']}[clip]??[];
    if(clip.startsWith('peel')&&this.room.notesHoldMode==='image')ids.push('notesStill'+clip.slice(4));this.warmClips(ids);
  }
  warmAvailable(){
    if(!this.active||this.preparing||this.failed)return;
    const ids=new Set();if(this.state==='entering'){ids.add('floorWait');ids.add('peel1');}
    for(const route of Object.values(this.routes())){
      if(route.action==='light')ids.add(this.variables.light==='left'?'lightToRight':'lightToLeft');
      else if(route.action==='peel')ids.add('peel'+(this.variables.notesCount+1));
      else ids.add({untie:'ropeUntie',tarzan:'tarzan',wave:'wave',takeCap:'takeCap',peek:'peek'}[route.action]);
    }this.warmClips(ids);
  }
  warmClips(ids){if(!this.resourceLoader||!this.active)return;this.warmController??=new AbortController();for(const id of ids){const clip=this.room.clips[id];if(clip)this.ensureClip(clip,this.warmController.signal).catch(error=>{if(this.active&&error.name!=='AbortError')this.warmError=error.message});}}
  async makeTrack(layer,clipId,signal,keepPlaying){
    const track=await super.makeTrack(layer,clipId,signal,keepPlaying),art=track.clip.room5Visual;if(!track.clip.placeholder||!art)return track;
    const node=track.node;node.classList.add('room5-placeholder');node.dataset.art=art.type;node.dataset.mode=art.mode??'';if(track.clip.duration)node.style.setProperty('--room5-duration',track.clip.duration+'s');
    const add=(name,parent=node)=>{const item=document.createElement('i');item.className='room5-'+name;parent.append(item);return item;};
    if(art.type==='background'){for(const name of ['desk','bottle','lamp-base','lamp-arm','lamp-head','beam'])add(name);}
    else if(art.type==='bulb'){for(const name of ['self-light','body','head','arm'])add(name);if(['tarzan'].includes(art.mode))add('swing-rope');if(['takeCap','holding','peek','jump'].includes(art.mode)){const held=add('held-cap');held.hidden=art.mode==='takeCap';}}
    else if(art.type==='notes'){
      node.dataset.count=String(art.count);const stack=add('note-stack');stack.style.opacity=art.count===4&&!art.peeling?'0':'1';
      for(let n=0;n<art.count-(art.peeling?1:0);n++){const ball=add('note-ball');ball.style.left=(60+(n%2)*12)+'%';ball.style.top=(74+Math.floor(n/2)*12)+'%';}
      if(art.peeling)add('peel');
    }else if(art.type==='rope'){for(const name of ['curtain','rope-line','knot'])add(name);}
    else if(art.type==='cap')add('cap');
    return track;
  }
  drawDebug(){
    if(!this.active)return;this.mask?.tick();if(this.mask)this.mask.debug.hidden=!this.debug;
    if(this.debug&&performance.now()-(this.lastDebug??0)<100)return;this.lastDebug=performance.now();LayerPlayer.prototype.drawDebug.call(this);if(!this.debug)return;
    const v=this.variables,c=this.conditions();this.debugOutput.textContent=[
      'ROOM5 / ライト='+v.light+'（完了方向='+v.direction+'） / 付箋='+v.notesCount+'/4（'+v.notes+'）',
      'ひも='+v.rope+' / 電球君='+v.bulb+' / 位置='+v.position+' / 蓋取得='+v.capTaken+' / 蓋独立表示='+v.capVisible,
      'クリア条件: 蓋='+c.cap+' / 付箋4枚='+c.notes+' / 左向き完了='+c.left+' / 進行='+v.clear,
      '操作可能: '+(Object.keys(this.routes()).map(id=>this.room.targets[id].label).join('・')||'なし'),
      'マスク同期: '+(this.mask?.track?.node instanceof HTMLVideoElement&&typeof this.mask.track.node.requestVideoFrameCallback==='function'?'動画フレーム時刻':'動画・仮素材の再生時刻')+' / '+(this.mask?.time??0).toFixed(2)+'秒',
      this.debugOutput.textContent,
      ...Object.keys(this.routes()).map(id=>this.room.targets[id].label+' 判定 ['+this.room.targets[id].rect.join(', ')+']'),
    ].join('\n');
  }
  fail(error){this.failed=true;super.fail(error);}
  deactivate(){this.mask?.pause();super.deactivate();}
  stop(){this.mask?.dispose();this.mask=null;this.warmController?.abort();this.warmController=null;this.localStageBank?.releaseExcept();super.stop();this.root.classList.remove('room5-scene','room5-paused');this.lastDebug=0;}
}
