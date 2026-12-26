// 背景動画のフレーム時刻から、独立小物とタップ判定を同じ多角形で切り抜く。
class LightMask {
  constructor(root,hosts,config,onUpdate){
    this.root=root;this.hosts=hosts;this.config=config;this.onUpdate=onUpdate;this.polygon=[];
    const ns='http://www.w3.org/2000/svg';this.debug=document.createElementNS(ns,'svg');this.debug.setAttribute('viewBox','0 0 2728 2048');this.debug.classList.add('light-mask-debug');this.debug.setAttribute('aria-hidden','true');this.outline=document.createElementNS(ns,'polygon');this.debug.append(this.outline);root.append(this.debug);
  }
  static validate(data){
    if(data.width!==2728||data.height!==2048)throw Error('光マスクの基準寸法を確認してください');
    for(const frames of Object.values(data.clips)){
      let last=-1,count=null;
      if(!frames.length)throw Error('光マスクのキーフレームがありません');
      for(const frame of frames){
        if(!Number.isFinite(frame.time)||frame.time<0||frame.time<=last||!Array.isArray(frame.points)||frame.points.length<3)throw Error('光マスクの時刻と輪郭を確認してください');
        if(count!==null&&count!==frame.points.length)throw Error('同じ動画のマスクは頂点数をそろえてください');
        if(!frame.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))throw Error('光マスクの座標は数値で指定してください');
        count=frame.points.length;last=frame.time;
      }
    }
    return data;
  }
  static sample(frames,time){
    if(!frames?.length)return [];
    let a=frames[0],b=a;
    for(const frame of frames){if(frame.time<=time)a=frame;else{b=frame;break;}b=a;}
    if(a.visible===false)return [];
    const t=a===b||b.visible===false||a.interpolation==='hold'?0:Math.max(0,Math.min(1,(time-a.time)/(b.time-a.time)));
    return a.points.map((point,i)=>point.map((value,j)=>value+(b.points[i][j]-value)*t));
  }
  static css(points,rect=[0,0,2728,2048]){
    if(!points.length)return 'polygon(0 0,0 0,0 0)';
    const [x,y,w,h]=rect;return 'polygon('+points.map(p=>((p[0]-x)/w*100).toFixed(5)+'% '+((p[1]-y)/h*100).toFixed(5)+'%').join(',')+')';
  }
  static intersects(points,rect){
    let out=points.map(p=>[...p]);const [x,y,w,h]=rect;
    for(const [axis,edge,sign]of [[0,x,1],[0,x+w,-1],[1,y,1],[1,y+h,-1]]){
      const input=out;out=[];if(!input.length)return false;
      let a=input[input.length-1],ai=sign*(a[axis]-edge)>=0;
      for(const b of input){const bi=sign*(b[axis]-edge)>=0;if(ai!==bi){const t=(edge-a[axis])/(b[axis]-a[axis]);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}if(bi)out.push(b);a=b;ai=bi;}
    }
    let area=0;for(let i=0;i<out.length;i++){const a=out[i],b=out[(i+1)%out.length];area+=a[0]*b[1]-b[0]*a[1];}return Math.abs(area)>.01;
  }
  contains(x,y){
    let inside=false;const poly=this.polygon;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++){
      const a=poly[i],b=poly[j],cross=(x-a[0])*(b[1]-a[1])-(y-a[1])*(b[0]-a[0]);
      if(Math.abs(cross)<.01&&x>=Math.min(a[0],b[0])&&x<=Math.max(a[0],b[0])&&y>=Math.min(a[1],b[1])&&y<=Math.max(a[1],b[1]))return true;
      if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }return inside;
  }
  follow(track){
    if(this.track===track)return;this.cancelFrame();this.track=track;this.generation=(this.generation??0)+1;
    this.update(track?.node instanceof HTMLVideoElement?track.node.currentTime:track?.time??0,true);this.watch();
  }
  watch(){
    const track=this.track,generation=this.generation;if(document.hidden||!track||!(track.node instanceof HTMLVideoElement)||typeof track.node.requestVideoFrameCallback!=='function')return;
    const frame=(_now,metadata)=>{if(generation!==this.generation||this.track!==track)return;this.update(metadata.mediaTime);this.callback=track.node.requestVideoFrameCallback(frame);};
    this.callback=track.node.requestVideoFrameCallback(frame);
  }
  update(time,force=false){
    const frames=this.config.clips[this.track?.clipId];if(!frames)throw Error('背景動画の光マスクが未登録です: '+this.track?.clipId);
    const points=LightMask.sample(frames,time),css=LightMask.css(points);this.time=time;
    if(!force&&css===this.signature)return;
    this.signature=css;this.polygon=points;
    for(const host of this.hosts.values()){host.style.clipPath=css;host.style.webkitClipPath=css;}
    this.outline.setAttribute('points',points.map(p=>p.join(',')).join(' '));this.onUpdate?.(points,css);
  }
  tick(){const track=this.track;if(!track||document.hidden)return;if(!(track.node instanceof HTMLVideoElement)||typeof track.node.requestVideoFrameCallback!=='function')this.update(track.node instanceof HTMLVideoElement?track.node.currentTime:track.time);}
  cancelFrame(){if(this.callback!==undefined&&this.track?.node instanceof HTMLVideoElement)this.track.node.cancelVideoFrameCallback?.(this.callback);this.callback=undefined;}
  pause(){this.cancelFrame();}
  resume(){this.cancelFrame();if(this.track){this.update(this.track.node instanceof HTMLVideoElement?this.track.node.currentTime:this.track.time,true);this.watch();}}
  dispose(){this.generation=(this.generation??0)+1;this.cancelFrame();this.track=null;this.debug.remove();for(const host of this.hosts.values()){host.style.clipPath='';host.style.webkitClipPath='';}this.hosts.clear();}
}
