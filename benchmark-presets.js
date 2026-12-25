// 追加の素材はこの一覧に登録する。fpsは書き出した素材の設定値で、実測値とは分ける。
const BENCHMARK_PRESETS = [[2728,2048],[1920,1440],[1364,1024],[800,800]].flatMap(([width,height])=>[12,15,24,30].map(fps=>({
  id:`${width}x${height}-${fps}`,width,height,fps,duration:2,src:`assets/benchmark/star-${width}x${height}-${fps}.mp4`,
})));
const BENCHMARK_KEY = { enabled:true,color:'#00FF00',similarity:.12,smoothness:.08,spill:.9 };
