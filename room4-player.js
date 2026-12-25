// ROOM4の独立した星・ビー玉・電球君の状態管理。既存ROOMの進行は変更しない。
class Room4Player extends AdventurePlayer {
  constructor(...args){
    super(...args);
    const nativeVisibility=this.visibilityHandler;
    this.visibilityHandler=()=>{
      nativeVisibility();
      if(!this.active||this.preparing)return;
      this.root.classList.toggle('room4-paused',document.hidden);
      for(const track of this.tracks.values())if(track.renderer){
        if(document.hidden)track.renderer.release(false);
        else track.renderer.bind(track.node,track.clip.chromaKey??{enabled:false});
      }
    };
  }
  async start(id,callbacks={}){
    this.failed=false;
    if(!Object.hasOwn(callbacks,'resources')){
      // 再試行でも初期素材から必要な分だけ取得する。全ROOM素材の取得には戻らない。
      const bank=this.resourceLoader??(this.room4Bank??=new StageMediaCache());
      callbacks={...callbacks,resources:bank.resources,resourceLoader:bank};
    }
    await super.start(id,callbacks);
    if(this.active){this.root.classList.add('room4-scene');this.root.classList.toggle('room4-paused',document.hidden);if(!this.preparing)this.warmAvailable();}
  }
  activate(){super.activate();this.root.classList.add('room4-scene');this.warmAvailable();}
  async go(destination){await super.go(destination);if(this.active)this.warmAvailable();}
  routes(){
    if(!this.active||this.preparing||this.failed||this.busy||this.exitRequested||this.state!=='playing')return {};
    const routes={},v=this.variables;
    for(const star of this.room.stars){
      const id=star.id;if(this.actionLocks.has(id))continue;
      if(v[id]==='off'){
        if(star.number===1||v['star'+(star.number-1)+'Lit'])routes[id]={layer:id,action:'on'};
      }else if(v[id]==='lit'&&star.number!==3){
        routes[id]={layer:id,action:id==='star4'&&v.marbleRolled&&!v.star4Pulled?'pull':'shake'};
      }else if(id==='star4'&&v[id]==='pulled')routes.star4Pulled={layer:id,action:'shakePulled'};
    }
    if(v.bulb==='waiting'&&!this.actionLocks.has('bulb'))routes.bulb={layer:'bulb',action:'wave'};
    if(!this.actionLocks.has('marble')){
      if(v.marble==='initial')routes.marbleInitial={layer:'marble',action:'roll'};
      if(v.marble==='movedVisible')routes.marbleMoved={layer:'marble',action:'collect'};
    }
    return routes;
  }
  tap(target){
    const route=this.routes()[target];if(!route)return;
    const {layer,action}=route,v=this.variables;
    if(action==='collect'){
      // 手振り中でも回収を優先し、開始時点で全タップを閉じる。
      v.marble='collecting';v.bulb='collecting';this.exitRequested=true;this.drawTargets();this.go('collecting');return;
    }
    const spec={on:[layer+'On','lighting'],shake:[layer+'Shake','shaking'],pull:['star4Pull','pulling'],shakePulled:['star4PulledShake','shakingPulled'],wave:['wave','waving'],roll:['marbleRoll','rolling']}[action];
    if(spec)this.changeLayer(layer,spec[0],spec[1]);
  }
  async changeLayer(layer,clipId,phase){
    if(!this.active||this.preparing)return false;
    const life=this.lifeVersion,previous=this.variables[layer];
    this.actionLocks.add(layer);this.variables[layer]=phase;this.drawTargets();this.drawDebug();
    this.warmFollowing(clipId);
    const ok=await this.replaceLayers({[layer]:clipId});
    if(life!==this.lifeVersion||!this.active)return false;
    if(!ok){this.variables[layer]=previous;this.actionLocks.delete(layer);}
    // ループ・静止画への切り替え完了後にだけ、次のタップを受け付ける。
    if(ok&&(this.room.clips[clipId].loop||this.room.clips[clipId].kind==='image'))this.actionLocks.delete(layer);
    this.drawTargets();this.drawDebug();if(ok)this.warmAvailable();return ok;
  }
  boundary(layer,track){
    if(!this.active||this.preparing||this.failed||this.tracks.get(layer)!==track||track.room4Complete||track.clip.loop)return;
    track.room4Complete=true;track.finished=true;
    const duration=track.clip.placeholder?track.clip.duration:track.node.duration;
    track.time=duration;this.playCues(track,duration);if(track.node instanceof HTMLVideoElement)track.node.pause();track.renderer?.draw();this.sound?.stopClip(track);
    const clip=track.clipId,v=this.variables;
    if(layer==='bulb'){
      if(clip==='enter'){v.bulb='waiting';this.go('playing');}
      else if(clip==='wave'&&v.bulb==='waving'&&!this.exitRequested)this.changeLayer('bulb','wait','waiting');
      else if(clip==='collect'){
        v.marble='collected';v.bulb='leaving';this.replaceLayers({marble:null});this.go('leaving');
      }else if(clip==='leave'){v.cleared=true;this.drawDebug();this.go('$next');}
      return;
    }
    if(layer==='marble'&&clip==='marbleRoll'){
      v.marbleRolled=true;v.marble='movedHidden';this.hideMarble();return;
    }
    const star=this.room.stars.find(item=>item.id===layer);if(!star)return;
    if(clip===layer+'On'){
      v[layer+'Lit']=true;
      this.changeLayer(layer,layer+'Loop','lit');
      if(layer==='star2'&&v.marble==='unseen')this.changeLayer('marble','marbleInitial','initial');
    }else if(clip===layer+'Shake')this.changeLayer(layer,layer+'Loop','lit');
    else if(clip==='star4Pull'){
      v.star4Pulled=true;this.changeLayer(layer,'star4PulledLoop','pulled');this.changeLayer('marble','marbleMoved','movedVisible');
    }else if(clip==='star4PulledShake')this.changeLayer(layer,'star4PulledLoop','pulled');
    this.drawTargets();this.drawDebug();
  }
  async hideMarble(){
    const life=this.lifeVersion;await this.replaceLayers({marble:null});
    if(this.active&&life===this.lifeVersion){this.actionLocks.delete('marble');this.drawTargets();this.drawDebug();this.warmAvailable();}
  }
  warmFollowing(clip){
    const next={enter:'wait',wave:'wait',collect:'leave',star4Pull:'star4PulledLoop',star4PulledShake:'star4PulledLoop'}[clip];
    const id=next??(clip.endsWith('On')?clip.slice(0,-2)+'Loop':clip.endsWith('Shake')?clip.slice(0,-5)+'Loop':null);
    if(id)this.warmClips([id]);
    if(clip==='star2On')this.warmClips(['marbleInitial']);
    if(clip==='star4Pull')this.warmClips(['marbleMoved']);
  }
  warmAvailable(){
    if(!this.active||this.preparing||this.failed)return;
    const ids=new Set();
    if(this.state==='entering'){ids.add('wait');ids.add('star1On');}
    for(const route of Object.values(this.routes())){
      if(route.action==='on')ids.add(route.layer+'On');
      else if(route.action==='shake')ids.add(route.layer+'Shake');
      else if(route.action==='pull')ids.add('star4Pull');
      else if(route.action==='shakePulled')ids.add('star4PulledShake');
      else if(route.action==='wave')ids.add('wave');
      else if(route.action==='roll')ids.add('marbleRoll');
      else if(route.action==='collect')ids.add('collect');
    }
    this.warmClips(ids);
  }
  warmClips(ids){
    if(!this.resourceLoader||!this.active)return;
    this.warmController??=new AbortController();
    for(const id of ids){const clip=this.room.clips[id];if(clip)this.ensureClip(clip,this.warmController.signal).catch(error=>{if(this.active&&error.name!=='AbortError')this.warmError=error.message});}
  }
  async makeTrack(layer,clipId,signal,keepPlaying){
    const track=await super.makeTrack(layer,clipId,signal,keepPlaying);
    const art=track.clip.room4Visual;
    if(track.clip.placeholder&&art){
      track.node.classList.add('room4-placeholder');if(track.clip.duration)track.node.style.setProperty('--room4-duration',track.clip.duration+'s');track.node.dataset.art=art.type;track.node.dataset.mode=art.mode??'';
      if(art.type==='star'){
        track.node.dataset.star=String(art.number);track.node.style.setProperty('--star-color',art.color);
        for(const name of ['light','cord','star']){const part=document.createElement('i');part.className='room4-'+name;track.node.append(part);}
      }else if(art.type==='bulb'){
        for(const name of ['mouse','body','head','arm']){const part=document.createElement('i');part.className='room4-'+name;track.node.append(part);}
      }else if(art.type==='marble'){const part=document.createElement('i');part.className='room4-marble';track.node.append(part);}
      else if(art.type==='background'){
        for(const name of ['window','floor']){const part=document.createElement('i');part.className='room4-'+name;track.node.append(part);}
      }
    }
    return track;
  }
  drawDebug(){
    LayerPlayer.prototype.drawDebug.call(this);if(!this.active)return;
    this.root.dataset.star3Lit=String(Boolean(this.variables.star3Lit));
    if(!this.debug)return;
    const names={off:'消灯',lighting:'点灯動作中',lit:'点灯済み',shaking:'揺れる動作中',pulling:'引っ張る動作中',pulled:'引っ張った後',shakingPulled:'引っ張った後の揺れ',unseen:'未表示',initial:'初期位置に表示',rolling:'転がる動作中',movedHidden:'移動後・非表示',movedVisible:'移動後・表示',collecting:'回収動作中',collected:'回収済み',entering:'登場',waiting:'待機',waving:'手振り',leaving:'退室'};
    const states=['star1','star2','star3','star4','marble','bulb'].map(id=>(this.room.variableLabels[id]??id)+'＝'+(names[this.variables[id]]??this.variables[id]));
    const status=[states.slice(0,4).join(' / '),states.slice(4).join(' / '),
      '星4引っ張り条件: 点灯完了='+Boolean(this.variables.star4Lit)+' / 転がり完了='+Boolean(this.variables.marbleRolled)+' / 引っ張り完了='+Boolean(this.variables.star4Pulled)+' / クリア='+Boolean(this.variables.cleared),
      '操作可能: '+(Object.keys(this.routes()).map(id=>this.room.targets[id].label).join('・')||'なし'),
      '独立動作中: '+([...this.actionLocks].join('・')||'なし')];
    this.debugOutput.textContent=status.join('\n')+'\n'+this.debugOutput.textContent;
    this.debugOutput.textContent+='\n'+Object.keys(this.routes()).map(id=>this.room.targets[id].label+' 判定 ['+this.room.targets[id].rect.join(', ')+']').join(' / ');

  }
  fail(error){this.failed=true;super.fail(error);}
  stop(){
    this.warmController?.abort();this.warmController=null;this.warmError=null;this.room4Bank?.releaseExcept();
    super.stop();this.root.classList.remove('room4-scene','room4-paused');
  }
}
