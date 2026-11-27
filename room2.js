// 本番素材では placeholder を削除し、src または sources を指定する。
// 時間は秒、矩形は2728×2048座標。レイヤーを省略すると現在の再生を維持する。
(() => {
  const placeholder = (label, duration, color, rect, loop = false) => ({
    label, duration, loop, placeholder: { color, rect },
  });
  ROOMS.room2 = {
    engine: 'layers',
    next: 'room1.5',
    initial: 'arrival',
    debug: true,
    music: null,
    layers: [
      { id: 'background', z: 0 },
      { id: 'bulb', z: 10 },
      { id: 'roommate', z: 20 },
      { id: 'combined', z: 30 },
    ],
    targets: {
      bulb: { label: '電球君', rect: [330, 650, 700, 1000] },
      roommate: { label: '同居人', rect: [1640, 620, 760, 1060] },
    },
    clips: {
      background: { label: '背景', kind: 'image', placeholder: { color: '#30281f', rect: [0, 0, 2728, 2048] } },
      enter: placeholder('部屋に入って水をくむ電球君', 3, '#ffdc76', [330, 650, 700, 1000]),
      idle: placeholder('立ち止まる電球君', 2, '#ffdc76', [330, 650, 700, 1000], true),
      observe: placeholder('クラッカーを観察する同居人', 2.5, '#7cced8', [1640, 620, 760, 1060], true),
      approach: placeholder('同居人に近づく。帽子をかぶれと言われる', 3, '#b8a3e8', [280, 570, 2150, 1140]),
      idle2: placeholder('立ち止まる電球君２', 2, '#ffdc76', [330, 650, 700, 1000], true),
      look: placeholder('ひもを見る', 1.5, '#7cced8', [1640, 620, 760, 1060]),
      pull: placeholder('ひもを引っ張る', 2.5, '#7cced8', [1640, 620, 760, 1060], true),
      return: placeholder('部屋に戻る', 2.5, '#ffdc76', [330, 650, 700, 1000]),
      stand: placeholder('たちあがる', 1.5, '#7cced8', [1640, 620, 760, 1060]),
      strong: placeholder('強く引っ張る', 2, '#efb579', [1640, 620, 760, 1060], true),
      burst: placeholder('クラッカー破裂', 1.5, '#ea908c', [280, 570, 2150, 1140]),
      broken: placeholder('電球君が割れてゲームオーバー', 2, '#bf8ba1', [280, 570, 2150, 1140], true),
    },
    states: {
      arrival: { layers: { background: 'background', bulb: 'enter', roommate: 'observe' }, ended: { bulb: 'waiting' } },
      waiting: { layers: { bulb: 'idle' }, taps: { roommate: { to: 'approach', afterLoop: 'roommate' } } },
      approach: { layers: { bulb: null, roommate: null, combined: 'approach' }, ended: { combined: 'branch' } },
      branch: { layers: { combined: null, bulb: 'idle2', roommate: 'look' }, ended: { roommate: 'pulling' }, taps: { bulb: { to: 'returning' } } },
      pulling: { layers: { roommate: 'pull' }, taps: { bulb: { to: 'returning' }, roommate: { to: 'standing', afterLoop: 'roommate' } } },
      standing: { layers: { roommate: 'stand' }, ended: { roommate: 'strong' }, taps: { bulb: { to: 'returning' } } },
      strong: { layers: { roommate: 'strong' }, taps: { bulb: { to: 'returning' }, roommate: { to: 'burst', afterLoop: 'roommate' } } },
      // 同居人のレイヤーを省略し、再生中の位置と状態を維持する。
      returning: { layers: { bulb: 'return' }, ended: { bulb: '$next' } },
      burst: { layers: { bulb: null, roommate: null, combined: 'burst' }, ended: { combined: 'gameover' } },
      gameover: { layers: { combined: 'broken' }, retryOnTap: true },
    },
  };
})();
