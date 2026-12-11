// ROOM1と同じ場所だが、進行設定は独立したステージとして管理する。
(() => {
  const actorRect = [880, 580, 950, 1120];
  const canRect = [1610, 1120, 440, 440];
  const placeholder = (label, duration, loop = false) => ({
    label, duration, loop,
    placeholder: {
      color: '#0000',
      rect: [0, 0, 2728, 2048],
      parts: [
        { label: '電球君', color: '#ffdc76', rect: actorRect },
        { label: 'ジョウロ', color: '#7cced8', rect: canRect },
      ],
    },
  });
  ROOMS['room1.5'] = {
    engine: 'layers',
    next: 'room3',
    initial: 'entering',
    debug: true,
    music: null,
    audio: { bgm: null, ambience: [], sounds: {} },
    layers: [
      { id: 'background', z: 0 },
      { id: 'bulb', z: 10 },
    ],
    targets: {
      bulb: { label: '電球君本体', rect: actorRect, priority: 0 },
      wateringCan: { label: 'ジョウロ', rect: canRect, priority: 10 },
    },
    clips: {
      background: {
        label: 'ROOM1と同じ自室（仮背景）',
        kind: 'image',
        placeholder: { color: '#18120c', rect: [0, 0, 2728, 2048] },
      },
      enter: placeholder('電球君が入って帽子をかぶる', 3),
      idle: placeholder('立ち止まる', 2, true),
      wave: placeholder('こっちに手をふる', 2),
      waterAndLeave: {
        ...placeholder('花に水をやっていると、隣の部屋からガラスが割れる音がして、部屋を出る', 5),
        // 本番ではtimeを動画開始からの秒数、srcを音声ファイルのパスにする。
        // srcがnullの間は音を鳴らさず、デバッグに合図の記録だけを表示する。
        soundCues: [{ time: 2.5, src: null, label: 'ガラスが割れる音' }],
      },
    },
    states: {
      entering: { layers: { background: 'background', bulb: 'enter' }, ended: { bulb: 'idle' } },
      idle: {
        layers: { bulb: 'idle' },
        lockDuringTransition: true,
        taps: { bulb: { to: 'waving' }, wateringCan: { to: 'leaving' } },
      },
      waving: { layers: { bulb: 'wave' }, ended: { bulb: 'idle' } },
      leaving: { layers: { bulb: 'waterAndLeave' }, ended: { bulb: '$next' } },
    },
  };
})();
