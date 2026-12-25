// 負荷確認用の無音MP4を生成する。実行例: node tools/generate-benchmark.cjs ffmpeg.exe
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'assets','benchmark'),ffmpeg=process.argv[2]||'ffmpeg';fs.mkdirSync(out,{recursive:true});
function crc(buf){let n=0xffffffff;for(const v of buf){n^=v;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)}return(n^0xffffffff)>>>0}
function chunk(type,data){const t=Buffer.from(type),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE(crc(Buffer.concat([t,data])));return Buffer.concat([n,t,data,c])}
const size=512,raw=Buffer.alloc((size*3+1)*size),light=[[45,105],[180,48],[300,58],[465,135],[450,330],[325,466],[115,438],[50,305]],star=[];
for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?36:83;star.push([256+Math.cos(a)*r,256+Math.sin(a)*r])}
function inside(x,y,poly){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit}return hit}
for(let y=0;y<size;y++)for(let x=0;x<size;x++){let color=[0,255,0];if(inside(x,y,light)){const hatch=(x*13+y*7)%47<3;color=hatch?[171,154,118]:[255,246,207]}if(inside(x,y,star))color=[255,207,75];const o=y*(size*3+1)+1+x*3;raw[o]=color[0];raw[o+1]=color[1];raw[o+2]=color[2]}
const ih=Buffer.alloc(13);ih.writeUInt32BE(size);ih.writeUInt32BE(size,4);ih[8]=8;ih[9]=2;
const patch=path.join(out,'star-light.png');fs.writeFileSync(patch,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
const dimensions=[[2728,2048],[1920,1440],[1364,1024],[800,800]],rates=[12,15,24,30],jobs=[];
for(const [w,h]of dimensions)for(const fps of rates)jobs.push({w,h,fps});let cursor=0;
async function run({w,h,fps}){const scale=w===800?1:w/2728,even=n=>Math.round(n/2)*2,part=even(600*scale),box=even(800*scale),x=80*scale,y=55*scale,file=`star-${w}x${h}-${fps}.mp4`;
 const filter=`[1:v]scale=${part}:${part},rotate=0.12*sin(PI*t):c=0x00ff00:ow=${box}:oh=${box},eq=brightness='0.025*sin(2*PI*t)':eval=frame[p];[0:v][p]overlay=x='(W-w)/2+${x}*sin(PI*t)':y='(H-h)/2+${y}*cos(PI*t)':shortest=1,format=yuv420p[v]`;
 const args=['-y','-loglevel','error','-f','lavfi','-i',`color=c=0x00ff00:s=${w}x${h}:r=${fps}:d=2`,'-loop','1','-framerate',String(fps),'-i',patch,'-filter_complex',filter,'-map','[v]','-t','2','-r',String(fps),'-c:v','libx264','-preset','veryfast','-crf','22','-threads','2','-g',String(fps*2),'-sc_threshold','0','-pix_fmt','yuv420p','-movflags','+faststart','-an',path.join(out,file)];
 await new Promise((resolve,reject)=>{const p=spawn(ffmpeg,args,{windowsHide:true,stdio:['ignore','ignore','pipe']});let error='';p.stderr.on('data',b=>error+=b);p.on('error',reject);p.on('close',code=>code?reject(Error(error)):resolve())});console.log(file+' '+fs.statSync(path.join(out,file)).size+' bytes');}
Promise.all(Array.from({length:3},async()=>{while(cursor<jobs.length)await run(jobs[cursor++])})).catch(e=>{console.error(e.message);process.exitCode=1});
