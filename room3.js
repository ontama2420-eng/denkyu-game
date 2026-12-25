// ROOM3。待機.mp4は投げる前・1回目後・2回目後で同じclipを使う。
(() => {
  const path = 'assets/room3/';
  const actor = [510, 570, 600, 1130], mouse = [1740, 1170, 480, 420];
  const fallback = {
    rect: [0, 0, 2728, 2048], color: '#332b21',
    parts: [{ rect: actor, color: '#ffe6a0', label: '電球君' }, { rect: mouse, color: '#aaa39a', label: 'ネズミ' }],
  };
  const video = (label, file, duration, loop = false) => ({
    label, src: path + file + '.mp4', duration, loop, fallback: { placeholder: fallback },
  });
  ROOMS.room3 = {
    engine: 'layers', controller: 'adventure', next: 'room4', initial: 'entering', debug: true,
    audio: { bgm: null, ambience: [], sounds: {} },
    variables: { throws: 0 }, variableLabels: { throws: '種を投げ終わった回数' },
    layers: [{ id: 'bulb', z: 10, displaySurface: 'room3-main' }],
    targets: { bulb: { label: '電球君', rect: actor }, mouse: { label: 'ネズミ', rect: mouse } },
    clips: {
      enter: video('登場.mp4', '登場', 2.0),
      wait: video('待機.mp4', '待機', 0.9, true),
      throw1: video('種を投げる1.mp4', '種を投げる1', 1.0),
      throw2: video('種を投げる2.mp4', '種を投げる2', 1.0),
      throw3: video('種を投げる3.mp4', '種を投げる3', 1.0),
      wait2: video('待機2.mp4', '待機2', 0.9, true),
      giveBag: video('カバンを渡す.mp4', 'カバンを渡す', 1.4),
      wait3: video('待機3.mp4', '待機3', 0.9, true),
      leave: video('移動.mp4', '移動', 1.8),
    },
    states: {
      entering: { layers: { bulb: 'enter' }, ended: { bulb: 'waiting' } },
      waiting: {
        layers: { bulb: 'wait' },
        taps: { bulb: { to: { by: 'throws', choices: ['throwing1', 'throwing2', 'throwing3'] } } },
      },
      throwing1: { layers: { bulb: 'throw1' }, ended: { bulb: { set: { throws: 1 }, to: 'waiting' } } },
      throwing2: { layers: { bulb: 'throw2' }, ended: { bulb: { set: { throws: 2 }, to: 'waiting' } } },
      throwing3: { layers: { bulb: 'throw3' }, ended: { bulb: { set: { throws: 3 }, to: 'waiting2' } } },
      waiting2: { layers: { bulb: 'wait2' }, taps: { mouse: { to: 'givingBag' } } },
      givingBag: { layers: { bulb: 'giveBag' }, ended: { bulb: 'waiting3' } },
      waiting3: { layers: { bulb: 'wait3' }, taps: { bulb: { to: 'leaving' }, mouse: { to: 'leaving' } } },
      leaving: { layers: { bulb: 'leave' }, terminal: true, ended: { bulb: '$next' } },
    },
  };
})();
