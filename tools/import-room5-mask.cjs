// JSON形式の輪郭データを確認し、ROOM5のマスク設定へ反映する。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),input=process.argv[2];
if(!input)throw Error('光マスクJSONのパスを指定してください');
const data=JSON.parse(fs.readFileSync(path.resolve(input),'utf8')),context={};
vm.runInNewContext(fs.readFileSync(path.join(root,'light-mask.js'),'utf8')+';this.Mask=LightMask;',context);
context.Mask.validate(data);
for(const id of ['lightLeft','lightRight','lightToRight','lightToLeft'])if(!data.clips[id])throw Error('光マスクが不足しています: '+id);
const output=path.join(root,'room5-masks.js');
fs.writeFileSync(output,'// 背景動画と同じ2728×2048座標・再生時刻の光マスク。\nconst ROOM5_MASKS = '+JSON.stringify(data,null,2)+';\n');
console.log('ROOM5の光マスクを反映しました。');
