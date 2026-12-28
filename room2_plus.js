// ROOM2+。座標・仮秒数・素材の名前はここで調整する。
(() => {
  const path = 'assets/room2_plus/';
  const key = { enabled: true, color: '#00FF00', similarity: 0.12, smoothness: 0.08, spill: 0.9 };
  const actor = [890, 770, 750, 970];
  const glass = [660, 1580, 640, 250], bag = [0, 1270, 650, 778];
  const cracker = [1350, 1480, 970, 568], confetti = [990, 1620, 1270, 410];
  const part = (rect, color, label) => ({ rect, color, label });
  const actorFallback = (withBag = false) => ({
    rect: actor, color: '#ffe6a0',
    parts: [part(actor, '#ffe6a0', '電球君'), ...(withBag ? [part([700, 1080, 310, 350], '#83adce', '背負ったカバン')] : [])],
  });
  const video = (label, file, duration, loop = false, fallback = actorFallback(), extra = {}) => ({
    label, src: path + file + '.mp4', duration, loop, chromaKey: key,
    fallback: { placeholder: fallback }, ...extra,
  });
  const image = (label, file, rect, color) => ({
    label, kind: 'image', src: path + file + '.png', fallback: { kind: 'image', placeholder: { rect, color } },
  });
  // 初期小物は0.1秒のMP4。先頭を透過済み静止面へ保持し、ループしない。
  const still = (label, file, rect, color, keyed = true) => ({
    label, kind: 'video', src: path + file + '.mp4', still: true,
    chromaKey: keyed ? key : undefined, fallback: { kind: 'image', placeholder: { rect, color } },
  });
  ROOMS['room2+'] = {
    engine: 'layers', controller: 'room2plus', next: 'room3', initial: 'discovery', debug: true,
    audio: { bgm: null, ambience: [], sounds: {} },
    variables: { discovered: false, glassCleared: false, bagWorn: false, crackerMoved: false, confettiMoved: false },
    variableLabels: { discovered: '発見完了', glassCleared: 'ガラス片付け完了', bagWorn: 'カバン装着完了', crackerMoved: 'クラッカー移動完了', confettiMoved: '紙吹雪移動完了' },
    // 背景2だけを装着開始時に奥へ移す。他の素材の深さは維持する。
    background2Order: { normal: 15, carrying: 5 },
    layers: [
      { id: 'background', z: 0 },
      { id: 'actorLight', z: 3, displaySurface: 'room2-plus-light' },
      { id: 'bulb', z: 10, displaySurface: 'room2-plus-bulb' },
      { id: 'background2', z: 15 },
      { id: 'glass', z: 20 }, { id: 'cracker', z: 30 }, { id: 'confetti', z: 40 },
      { id: 'bag', z: 50 },
      // 前景の設定は保持するが、今回指定の通常構成では表示しない。
      { id: 'foreground', z: 60 },
      // 通常の電球君と同じ固定描画面を引き継ぎ、退室だけ最前面へ移す。
      { id: 'exit', z: 70, displaySurface: 'room2-plus-bulb' },
    ],
    targets: {
      glass: { label: 'ガラス片', rect: glass }, bag: { label: 'カバン', rect: bag },
      cracker: { label: 'クラッカー', rect: cracker }, confetti: { label: '紙吹雪', rect: confetti },
    },
    clips: {
      // 背景・人物・小物が一体の動画。仮表示も一つのトラック内にまとめる。
      discover: video('同居人発見.mp4', '同居人発見', 2.5, false, {
        rect: [0, 0, 2728, 2048], color: '#30291f',
        parts: [part(actor, '#ffe6a0', '電球君'), part(glass, '#c4e3e7', 'ガラス片'),
          part(cracker, '#e5ad82', 'クラッカー'), part(confetti, '#cb9fbf', '紙吹雪'), part(bag, '#83adce', 'カバン')],
      }, { chromaKey: undefined }),
      idle: video('立ち止まる.mp4', '立ち止まる', 0.9, true),
      clean: video('ガラス片付け.mp4', 'ガラス片付け', 1.4),
      // カバンはwearing.layersで動画開始と同じ描画フレームに消す。
      wear: video('カバンを背負う.mp4', 'カバンを背負う', 1.8, false, actorFallback(true), { background2BehindActor: true, src: path + 'カバンを背負う.mp4?v=room2plus-light-1' }),
      wearLight: video('カバンを背負う光.mp4', 'カバンを背負う光', 1.8, false, { rect: [0, 0, 2728, 2048], color: 'transparent' }, { audio: { enabled: false } }),
      bagIdle: video('背負って待機.mp4', '背負って待機', 0.9, true, actorFallback(true), { background2BehindActor: true, src: path + '背負って待機.mp4?v=room2plus-light-1' }),
      crackerMove: video('クラッカー移動.mp4', 'クラッカー移動', 1.2, false, { rect: cracker, color: '#e5ad82' }, {
        chromaKey: key, fallback: { placeholder: { rect: cracker, color: '#e5ad82' }, motionTo: [2220, 1030, 390, 330] },
      }),
      confettiMove: video('紙吹雪移動.mp4', '紙吹雪移動', 1.3, false, { rect: confetti, color: '#cb9fbf' }, {
        chromaKey: key, fallback: { placeholder: { rect: confetti, color: '#cb9fbf' }, motionTo: [2110, 1630, 540, 260] },
      }),
      leave: video('退室.mp4', '退室', 1.8, false, actorFallback(true), { background2BehindActor: true, src: path + '退室.mp4?v=room2plus-light-1' }),
      leaveLight: video('退室光.mp4', '退室光', 1.8, false, { rect: [0, 0, 2728, 2048], color: 'transparent' }, { audio: { enabled: false } }),
      // 実素材の初期表示。背景は不透明、他の小物は既存クロマキーで透過する。
      background: { label: '背景1.jpg', kind: 'image', src: path + '背景1.jpg',
        placement: { x: 0, y: 0, width: 2728, height: 2048, fit: 'fill' },
        fallback: { kind: 'image', placeholder: { rect: [0, 0, 2728, 2048], color: '#000' } } },
      background2: still('背景2.mp4', '背景2', [0, 0, 2728, 2048], 'transparent'),
      glassInitial: still('ガラス.mp4', 'ガラス', glass, '#c4e3e7'),
      bagInitial: still('カバン.mp4', 'カバン', bag, '#83adce'),
      crackerInitial: still('クラッカー.mp4', 'クラッカー', cracker, '#e5ad82'),
      confettiInitial: still('紙吹雪.mp4', '紙吹雪', confetti, '#cb9fbf'),
      foreground: image('前景（任意・未配置時は透明）', '前景', [0, 0, 2728, 2048], 'transparent'),
    },
    states: {
      discovery: {
        layers: { bulb: 'discover' },
        ended: { bulb: { set: { discovered: true }, to: 'idleBare' } },
      },
      idleBare: {
        // 発見動画の終了後、すべての先頭フレームがそろってから一度に構成を切り替える。
        layers: { background: 'background', bulb: 'idle', background2: 'background2', glass: 'glassInitial', cracker: 'crackerInitial', confetti: 'confettiInitial', bag: 'bagInitial', foreground: null, exit: null, actorLight: null },
        taps: { glass: { to: 'cleaning' }, bag: { to: 'cleaning' } },
      },
      cleaning: { layers: { glass: 'clean' }, ended: { glass: { set: { glassCleared: true }, to: 'idleClean' } } },
      idleClean: { layers: { glass: null }, taps: { bag: { to: 'wearing' } } },
      wearing: {
        layers: { bulb: 'wear', actorLight: 'wearLight', bag: null },
        ended: { bulb: { set: { bagWorn: true }, to: { when: { crackerMoved: true, confettiMoved: true }, yes: 'leaving', no: 'idleBag' } } },
      },
      idleBag: { layers: { bulb: 'bagIdle', actorLight: null, bag: null } },
      leaving: { layers: { bulb: null, exit: 'leave', actorLight: 'leaveLight', bag: null, foreground: null }, terminal: true, ended: { exit: '$next' } },
    },
    actions: {
      moveCracker: { target: 'cracker', layer: 'cracker', requiresTrack: true, clip: 'crackerMove', done: 'crackerMoved', when: { discovered: true, confettiMoved: true } },
      moveConfetti: { target: 'confetti', layer: 'confetti', requiresTrack: true, clip: 'confettiMove', done: 'confettiMoved', when: { discovered: true } },
    },
    completion: { when: { glassCleared: true, bagWorn: true, crackerMoved: true, confettiMoved: true }, to: 'leaving' },
  };
})();
