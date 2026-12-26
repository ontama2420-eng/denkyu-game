// 光の輪郭は2728×2048基準。背景動画と同じ秒数で記録する。追加動画は再生しない。
const ROOM5_MASKS = (() => {
  const left=[[1070,180],[1440,230],[1550,950],[1530,2048],[40,2048],[0,850]];
  const right=[[1300,180],[1610,230],[2710,850],[2710,2048],[1440,2048],[1350,950]];
  return {
    width:2728,height:2048,
    clips:{
      lightLeft:[{time:0,points:left}],
      lightRight:[{time:0,points:right}],
      lightToRight:[{time:0,points:left},{time:1.8,points:right}],
      lightToLeft:[{time:0,points:right},{time:1.8,points:left}],
    },
  };
})();
