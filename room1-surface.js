// ROOM1の表示面を固定する。動画のデコード・音声・タップはgame.jsが管理する。
class Room1Surface {
  constructor(stage) {
    this.stage = stage;
    this.unavailable = location.protocol === 'file:';
  }

  show(video, clipId) {
    if (this.unavailable) return;
    try {
      if (!this.renderer) {
        this.renderer = new ChromaKeySurface(() => this.fallback());
        this.renderer.canvas.className = 'room1-surface';
        this.renderer.canvas.setAttribute('aria-hidden', 'true');
        this.renderer.canvas.hidden = true;
        this.stage.insertBefore(this.renderer.canvas, this.stage.querySelector('#overlay'));
      }
      if (video.readyState < 2 || video.seeking || video.currentSrc !== video.src) return;
      // 同じcanvasを残して入力だけ交換。色抜き・フェード・縮小はしない。
      this.renderer.bind(video, { enabled: false });
      this.renderer.canvas.dataset.clip = clipId;
      this.renderer.canvas.hidden = false;
      this.stage.classList.add('room1-gpu');
    } catch { this.fallback(); }
  }

  hide() {
    this.renderer?.release(false);
    if (this.renderer) this.renderer.canvas.hidden = true;
    this.stage.classList.remove('room1-gpu');
  }

  dispose() { this.hide(); this.renderer?.dispose(); this.renderer = null; }

  fallback() {
    this.hide();
    this.unavailable = true;
  }
}
