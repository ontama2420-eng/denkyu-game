// 日本語の元素材名と配信用ファイルの対応はREADMEに記載する。
(() => {
  const path = 'assets/room2/';
  const key = { enabled: true, color: '#00FF00', similarity: 0.12, smoothness: 0.08, spill: 0.9 };
  const video = (label, file, loop = false, extra = {}) => ({
    label, src: path + file + '.mp4', loop, ...extra,
  });
  const roommate = (label, file, loop = false, extra = {}) =>
    video(label, file, loop, { chromaKey: key, ...extra });
  ROOMS.room2 = {
    engine: 'layers',
    next: 'room1.5',
    initial: 'arrival',
    debug: false,
    music: null,
    audio: { bgm: null, ambience: [], sounds: {} },
    layers: [
      { id: 'background', z: 0 },
      { id: 'bulb', z: 10, displaySurface: 'room2-base' },
      { id: 'roommate', z: 20 },
      { id: 'combined', z: 30, displaySurface: 'room2-base' },
      { id: 'foreground', z: 40 },
    ],
    targets: {
      bulb: { label: '電球君', rect: [1100, 700, 460, 520] },
      roommate: { label: '同居人', rect: [1410, 960, 1100, 1088] },
    },
    clips: {
      enter: video('水くみ', 'enter'),
      filling: video('くみ中', 'filling', true, { src: path + 'filling.mp4?v=filling-update-1' }),
      observe: roommate('観察', 'observe', true),
      hat: video('帽子をかぶれ', 'hat', false, { src: path + 'hat.mp4?v=hat-update-1' }),
      idle: video('立ち止まる', 'idle', true),
      observe1: roommate('観察１', 'observe1', false, { nextClip: 'observe2' }),
      observe2: roommate('観察２', 'observe2', true),
      home: video('部屋にもどる', 'home'),
      observe3: roommate('観察３', 'observe3', false, { nextClip: 'observe4' }),
      observe4: roommate('観察４', 'observe4', true),
      gameover: video('ゲームオーバー', 'gameover'),
      overScreen: { kind: 'screen', label: 'ゲームオーバー', instruction: '画面をタップしてやり直す' },
      foreground: video('前景', 'foreground', false, { src: path + 'foreground.mp4?v=foreground-update-1', chromaKey: key, still: true }),
    },
    states: {
      arrival: {
        layers: { background: null, bulb: 'enter', roommate: 'observe', foreground: 'foreground' },
        ended: { bulb: 'waiting' },
      },
      waiting: {
        layers: { bulb: 'filling' },
        taps: { roommate: { to: 'approach', afterLoop: 'roommate' } },
      },
      approach: {
        layers: { bulb: null, roommate: null, combined: 'hat' },
        ended: { combined: 'branch' },
      },
      branch: {
        layers: { combined: null, bulb: 'idle', roommate: 'observe1' },
        taps: {
          bulb: { to: 'returning' },
          roommate: { to: 'escalating', afterLoop: 'roommate', whenClip: { layer: 'roommate', id: 'observe2' } },
        },
      },
      escalating: {
        layers: { roommate: 'observe3' },
        taps: {
          bulb: { to: 'returning' },
          roommate: { to: 'burst', afterLoop: 'roommate', whenClip: { layer: 'roommate', id: 'observe4' } },
        },
      },
      // 同居人は独立再生を続け、観察１→２・観察３→４も帰宅中に継続する。
      returning: { layers: { bulb: 'home' }, ended: { bulb: '$next' } },
      burst: {
        layers: { bulb: null, roommate: null, combined: 'gameover' },
        ended: { combined: 'gameover' },
      },
      gameover: { layers: { combined: 'overScreen', foreground: null }, retryOnTap: true },
    },
  };
})();
