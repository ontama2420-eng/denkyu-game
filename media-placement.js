// 動画・描画面・タップを共通の2728×2048座標へ配置する。
class MediaPlacement {
  static read(value = {}, z = 0) {
    const p = Array.isArray(value) ? { x:value[0], y:value[1], width:value[2], height:value[3] } : value ?? {};
    const result = { x:p.x ?? 0, y:p.y ?? 0, width:p.width ?? 2728, height:p.height ?? 2048, z:p.z ?? z, fit:p.fit ?? 'contain' };
    if (![result.x,result.y,result.width,result.height,result.z].every(Number.isFinite) || result.width<=0 || result.height<=0) throw new Error('動画の配置座標・大きさを確認してください');
    return result;
  }
  static apply(element, value, z = 0) {
    const p=this.read(value,z);
    Object.assign(element.style,{left:p.x/2728*100+'%',top:p.y/2048*100+'%',width:p.width/2728*100+'%',height:p.height/2048*100+'%',zIndex:String(p.z),objectFit:p.fit});
    return p;
  }
  static targetRect(config, tracks) {
    const track=config.followLayer && tracks.get(config.followLayer);
    if (!track) return config.rect ?? [0,0,0,0];
    const p=this.read(track.clip.placement);return [p.x,p.y,p.width,p.height];
  }
}
