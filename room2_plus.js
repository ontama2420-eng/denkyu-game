// ROOM2+。座標・仮秒数・素材の名前はここで調整する。
(() => {
  const path = 'assets/room2_plus/';
  const key = { enabled: true, color: '#00FF00', similarity: 0.12, smoothness: 0.08, spill: 0.9 };
  const actor = [480, 520, 570, 1160];
  const glass = [1100, 1280, 450, 300], bag = [1100, 850, 330, 390];
  const cracker = [1710, 1040, 390, 330], confetti = [1570, 1510, 600, 260];
  const part = (rect, color, label) => ({ rect, color, label });
  const actorFallback = (withBag = false) => ({
    rect: actor, color: '#ffe6a0',
    parts: [part(actor, '#ffe6a0', '電球君'), ...(withBag ? [part([700, 1080, 310, 350], '#83adce', '背負ったカバン')] : [])],
  });
  const video = (label, file, duration, loop = false, fallback = actorFallback(), extra = {}) => ({
    label, src: path + file + '.mp4', duration, loop,
    fallback: { placeholder: fallback }, ...extra,
  });
  const image = (label, file, rect, color) => ({
    label, kind: 'image', src: path + file + '.png', fallback: { kind: 'image', placeholder: { rect, color } },
  });
  ROOMS['room2+'] = {
    engine: 'layers', controller: 'adventure', next: 'room3', initial: 'discovery', debug: true,
    audio: { bgm: null, ambience: [], sounds: {} },
    variables: { discovered: false, glassCleared: false, bagWorn: false, crackerMoved: false, confettiMoved: false },
    variableLabels: { discovered: '発見完了', glassCleared: 'ガラス片付け完了', bagWorn: 'カバン装着完了', crackerMoved: 'クラッカー移動完了', confettiMoved: '紙吹雪移動完了' },
    layers: [
      { id: 'background', z: 0 }, { id: 'bulb', z: 10, displaySurface: 'room2-plus-bulb' },
      { id: 'bag', z: 20 }, { id: 'confetti', z: 30 }, { id: 'cracker', z: 40 },
      { id: 'glass', z: 50 }, { id: 'foreground', z: 60 },
    ],
    targets: {
      glass: { label: 'ガラス片', rect: glass }, bag: { label: 'カバン', rect: bag },
      cracker: { label: 'クラッカー', rect: cracker }, confetti: { label: '紙吹雪', rect: confetti },
    },
    clips: {
      discover: video('同居人発見.mp4', '同居人発見', 2.5),
      idle: video('立ち止まる.mp4', '立ち止まる', 0.9, true),
      clean: video('ガラス片付け.mp4', 'ガラス片付け', 1.4),
      wear: video('カバンを背負う.mp4', 'カバンを背負う', 1.8, false, actorFallback(true), {
        // 仮の秒数。本素材に合わせてここだけ調整する。最終的には装着完了時にも非表示になる。
        layerCues: [{ time: 1.0, hide: 'bag' }],
      }),
      bagIdle: video('背負って待機.mp4', '背負って待機', 0.9, true, actorFallback(true)),
      crackerMove: video('クラッカー移動.mp4', 'クラッカー移動', 1.2, false, { rect: cracker, color: '#e5ad82' }, {
        chromaKey: key, fallback: { placeholder: { rect: cracker, color: '#e5ad82' }, motionTo: [2220, 1030, 390, 330] },
      }),
      confettiMove: video('紙吹雪移動.mp4', '紙吹雪移動', 1.3, false, { rect: confetti, color: '#cb9fbf' }, {
        chromaKey: key, fallback: { placeholder: { rect: confetti, color: '#cb9fbf' }, motionTo: [2110, 1630, 540, 260] },
      }),
      leave: video('退室.mp4', '退室', 1.8, false, actorFallback(true)),
      // 初期表示用の名前・形式は仮。MP4へ変更する場合はkindとchromaKey等も指定する。
      background: image('背景（初期表示・仮）', '背景', [0, 0, 2728, 2048], '#30291f'),
      glassInitial: image('ガラス片（初期表示・仮）', 'ガラス片', glass, '#c4e3e7'),
      bagInitial: image('カバン（初期表示・仮）', 'カバン', bag, '#83adce'),
      crackerInitial: image('クラッカー（初期表示・仮）', 'クラッカー', cracker, '#e5ad82'),
      confettiInitial: image('紙吹雪（初期表示・仮）', '紙吹雪', confetti, '#cb9fbf'),
      foreground: image('前景（任意・未配置時は透明）', '前景', [0, 0, 2728, 2048], 'transparent'),
    },
    states: {
      discovery: {
        layers: { background: 'background', bulb: 'discover', bag: 'bagInitial', glass: 'glassInitial', cracker: 'crackerInitial', confetti: 'confettiInitial', foreground: 'foreground' },
        ended: { bulb: { set: { discovered: true }, to: 'idleBare' } },
      },
      idleBare: { layers: { bulb: 'idle' }, taps: { glass: { to: 'cleaning' }, bag: { to: 'cleaning' } } },
      cleaning: { layers: { bulb: 'clean' }, ended: { bulb: { set: { glassCleared: true }, to: 'idleClean' } } },
      idleClean: { layers: { bulb: 'idle', glass: null }, taps: { bag: { to: 'wearing' } } },
      wearing: {
        layers: { bulb: 'wear' },
        ended: { bulb: { set: { bagWorn: true }, to: { when: { crackerMoved: true, confettiMoved: true }, yes: 'leaving', no: 'idleBag' } } },
      },
      idleBag: { layers: { bulb: 'bagIdle', bag: null } },
      leaving: { layers: { bulb: 'leave', bag: null }, terminal: true, ended: { bulb: '$next' } },
    },
    actions: {
      moveCracker: { target: 'cracker', layer: 'cracker', clip: 'crackerMove', done: 'crackerMoved', when: { discovered: true } },
      moveConfetti: { target: 'confetti', layer: 'confetti', clip: 'confettiMove', done: 'confettiMoved', when: { discovered: true } },
    },
    completion: { when: { glassCleared: true, bagWorn: true, crackerMoved: true, confettiMoved: true }, to: 'leaving' },
  };
})();
