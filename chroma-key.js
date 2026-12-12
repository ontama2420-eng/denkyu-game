// 同居人と緑背景の前景に使うGPU描画。座標と出力寸法は元動画に合わせる。
class ChromaKeySurface {
  constructor(onError) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'scene-media keyed-video';
    this.gl = this.canvas.getContext('webgl', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false,
      stencil: false, preserveDrawingBuffer: true,
    });
    if (!this.gl) throw new Error('この端末ではクロマキー用のWebGLを利用できません');
    this.onError = onError;
    this.lost = event => {
      event.preventDefault();
      this.onError(new Error('描画が中断されました。読み込みをやり直してください'));
    };
    this.canvas.addEventListener('webglcontextlost', this.lost);
    const gl = this.gl;
    const vertex = this.shader(gl.VERTEX_SHADER, `
      attribute vec2 position;
      varying vec2 uv;
      void main() {
        gl_Position = vec4(position, 0.0, 1.0);
        uv = vec2((position.x + 1.0) * 0.5, (1.0 - position.y) * 0.5);
      }`);
    const fragment = this.shader(gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D picture;
      uniform vec3 keyColor;
      uniform float similarity;
      uniform float smoothness;
      uniform float spill;
      uniform float enabled;
      varying vec2 uv;
      vec2 chroma(vec3 rgb) {
        return vec2(dot(rgb, vec3(-0.168736, -0.331264, 0.5)),
                    dot(rgb, vec3(0.5, -0.418688, -0.081312)));
      }
      void main() {
        vec3 color = texture2D(picture, uv).rgb;
        float distanceToKey = distance(chroma(color), chroma(keyColor));
        float alpha = mix(1.0, smoothstep(similarity, similarity + smoothness, distanceToKey), enabled);
        float greenKey = step(max(keyColor.r, keyColor.b) + 0.01, keyColor.g);
        color.g = mix(color.g, min(color.g, max(color.r, color.b)), spill * greenKey * enabled);
        gl_FragColor = vec4(color * alpha, alpha);
      }`);
    this.program = gl.createProgram();
    gl.attachShader(this.program, vertex);
    gl.attachShader(this.program, fragment);
    gl.linkProgram(this.program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error('クロマキーの描画を準備できません');
    gl.useProgram(this.program);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(this.program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.uniforms = Object.fromEntries(['keyColor', 'similarity', 'smoothness', 'spill', 'enabled']
      .map(name => [name, gl.getUniformLocation(this.program, name)]));
    gl.uniform1i(gl.getUniformLocation(this.program, 'picture'), 0);
    this.inUse = false;
  }

  shader(type, source) {
    const shader = this.gl.createShader(type);
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      this.gl.deleteShader(shader);
      throw new Error('クロマキーのシェーダーを準備できません');
    }
    return shader;
  }

  bind(video, config) {
    this.release(false);
    this.inUse = true;
    this.video = video;
    this.config = config;
    const generation = this.generation;
    const gl = this.gl;
    if (Math.max(video.videoWidth, video.videoHeight) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
      throw new Error('この端末で扱える動画サイズを超えています');
    }
    // 同じ大きさでも再代入すると描画バッファが初期化されるので避ける。
    if (this.canvas.width !== video.videoWidth) this.canvas.width = video.videoWidth;
    if (this.canvas.height !== video.videoHeight) this.canvas.height = video.videoHeight;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.draw();
    const update = () => {
      if (!this.inUse || this.video !== video || this.generation !== generation) return;
      try {
        if (video.readyState >= 2 && this.lastTime !== video.currentTime) this.draw();
      } catch (error) {
        this.release();
        this.onError(error);
        return;
      }
      this.callback = 'requestVideoFrameCallback' in video
        ? video.requestVideoFrameCallback(update) : requestAnimationFrame(update);
    };
    this.callback = 'requestVideoFrameCallback' in video
      ? video.requestVideoFrameCallback(update) : requestAnimationFrame(update);
  }

  draw() {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error('クロマキーの描画が中断されました');
    if (!this.video || this.video.readyState < 2) return;
    const config = this.config;
    const hex = config.color ?? '#00FF00';
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('クロマキーの色は#RRGGBBで指定してください');
    const color = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    gl.useProgram(this.program);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform3fv(this.uniforms.keyColor, color);
    gl.uniform1f(this.uniforms.similarity, config.similarity ?? 0.12);
    gl.uniform1f(this.uniforms.smoothness, Math.max(0.001, config.smoothness ?? 0.08));
    gl.uniform1f(this.uniforms.spill, config.spill ?? 0.9);
    gl.uniform1f(this.uniforms.enabled, config.enabled === false ? 0 : 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.lastTime = this.video.currentTime;
  }

  release(remove = true) {
    this.generation = (this.generation ?? 0) + 1;
    this.inUse = false;
    if (this.video && this.callback !== undefined) {
      if ('cancelVideoFrameCallback' in this.video) this.video.cancelVideoFrameCallback(this.callback);
      else cancelAnimationFrame(this.callback);
    }
    this.callback = undefined;
    this.video = null;
    this.lastTime = null;
    if (remove) this.canvas.remove();
  }

  dispose() {
    this.release();
    const gl = this.gl;
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    gl.deleteTexture(this.texture);
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
