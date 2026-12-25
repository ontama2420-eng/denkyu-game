// 素材フォルダー「Room 1+」を、ゲーム内では独立したROOM1.5として登録する。
(() => {
  const path = 'assets/room1_5/';
  const actorRect = [760, 550, 520, 760];
  const canRect = [1030, 740, 190, 230];
  const video = (label, file, loop = false) => ({ label, src: path + file + '.mp4', loop });
  ROOMS['room1.5'] = {
    engine: 'layers',
    next: 'room2+',
    initial: 'entering',
    debug: false,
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
      enter: video('帽子をかぶる', 'enter'),
      idle: video('立ち止まる', 'idle', true),
      wave: video('こっちに手をふる', 'wave'),
      waterAndLeave: {
        ...video('花に水をやる', 'leave'),
        // 効果音は未登録。timeは従来の仮設定で、音声素材追加時に本番のタイミングへ調整する。
        soundCues: [{ time: 2.5, src: null, label: 'ガラスが割れる音' }],
      },
    },
    states: {
      entering: { layers: { background: null, bulb: 'enter' }, ended: { bulb: 'idle' } },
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
