// ROOM4の素材名・仮座標・仮秒数は、このファイルだけで調整する。
(() => {
  const path = 'assets/room4/';
  const key = { enabled:true, color:'#00FF00', similarity:0.12, smoothness:0.08, spill:0.9 };
  const actor = [170,1240,430,610];
  const marbleInitial = [1010,1430,120,120], marbleMoved = [2200,1650,120,120];
  const stars = [
    { id:'star1', number:1, rect:[190,200,430,1170], hit:[290,215,230,255], color:'#ffe6a0' },
    { id:'star2', number:2, rect:[820,170,430,1170], hit:[920,185,230,255], color:'#ffdb85' },
    { id:'star3', number:3, rect:[1450,230,430,1170], hit:[1550,245,230,255], color:'#b7a5cd' },
    { id:'star4', number:4, rect:[2080,190,430,1170], hit:[2180,205,230,255], color:'#f0c677' },
  ];
  const pulled = [1960,370,430,1350], pulledHit = [2060,385,230,255];
  const video = (name,duration,loop,rect,visual,extra={}) => ({
    label:name+'.mp4', src:path+name+'.mp4', duration, loop,
    chromaKey:key, room4Visual:visual,
    fallback:{placeholder:{rect,color:'transparent'}}, ...extra,
  });
  const image = (name,rect,visual) => ({
    label:name+'.png', kind:'image', src:path+name+'.png', room4Visual:visual,
    fallback:{kind:'image',placeholder:{rect,color:'transparent'}},
  });
  const clips = {
    background:image('背景',[0,0,2728,2048],{type:'background'}),
    enter:video('窓から登場',3.0,false,actor,{type:'bulb',mode:'enter'}),
    wait:video('待機',1.5,true,actor,{type:'bulb',mode:'wait'}),
    wave:video('手を振る',1.5,false,actor,{type:'bulb',mode:'wave'}),
    collect:video('ビー玉回収',2.4,false,actor,{type:'bulb',mode:'collect'}, {
      // 本素材の「拾う瞬間」に合わせて、この秒数を調整する。
      layerCues:[{time:1.2,hide:'marble'}],
    }),
    leave:video('鼠に乗って退室',3.0,false,actor,{type:'bulb',mode:'leave'}),
    marbleInitial:image('ビー玉初期',marbleInitial,{type:'marble',mode:'initial'}),
    marbleRoll:video('ビー玉転がる',1.8,false,marbleInitial,{type:'marble',mode:'rolling'}, {
      fallback:{placeholder:{rect:marbleInitial,color:'transparent'},motionTo:marbleMoved},
    }),
    marbleMoved:image('ビー玉移動後',marbleMoved,{type:'marble',mode:'moved'}),
  };
  const targets = {
    bulb:{label:'電球君',rect:actor},
    marbleInitial:{label:'最初のビー玉',rect:marbleInitial,priority:5},
    marbleMoved:{label:'移動後のビー玉',rect:marbleMoved,priority:5},
    star4Pulled:{label:'引っ張った星4',rect:pulledHit},
  };
  const variables = {bulb:'entering',marble:'unseen',marbleRolled:false,star4Pulled:false,cleared:false};
  const labels = {bulb:'電球君',marble:'ビー玉',marbleRolled:'ビー玉転がり完了',star4Pulled:'星4引っ張り完了',cleared:'ステージクリア'};
  for(const star of stars){
    const id=star.id,n=star.number,art=mode=>({type:'star',number:n,mode,color:star.color});
    variables[id]='off';variables[id+'Lit']=false;labels[id]='星'+n;labels[id+'Lit']='星'+n+'点灯完了';
    targets[id]={label:'星'+n,rect:star.hit};
    clips[id+'Off']=image('星'+n+'消灯',star.rect,art('off'));
    clips[id+'On']=video('星'+n+'点灯',1.4,false,star.rect,art('lighting'));
    clips[id+'Loop']=video('星'+n+'明かり',1.6,true,star.rect,art(n===3?'weak':'flicker'));
    if(n!==3)clips[id+'Shake']=video('星'+n+'揺れる',1.2,false,star.rect,art('shake'));
  }
  clips.star4Pull=video('星4引っ張る',1.8,false,stars[3].rect,{type:'star',number:4,mode:'pull',color:stars[3].color},{
    fallback:{placeholder:{rect:stars[3].rect,color:'transparent'},motionTo:pulled},
  });
  clips.star4PulledLoop=video('星4引っ張った後',1.6,true,pulled,{type:'star',number:4,mode:'pulled',color:stars[3].color});
  clips.star4PulledShake=video('星4引っ張った後揺れる',1.2,false,pulled,{type:'star',number:4,mode:'shakePulled',color:stars[3].color});
  ROOMS.room4 = {
    engine:'layers',controller:'room4',next:'room5',initial:'entering',debug:true,
    audio:{bgm:null,ambience:[],sounds:{}}, stars, targets, clips, variables, variableLabels:labels,
    layers:[{id:'background',z:0},{id:'star4',z:10},{id:'star3',z:20},{id:'star2',z:30},{id:'star1',z:40},{id:'marble',z:50},{id:'bulb',z:60}],
    states:{
      entering:{layers:{background:'background',star1:'star1Off',star2:'star2Off',star3:'star3Off',star4:'star4Off',marble:null,bulb:'enter'}},
      playing:{layers:{bulb:'wait'}},
      collecting:{layers:{bulb:'collect'},terminal:true},
      leaving:{layers:{bulb:'leave'},terminal:true},
    },
  };
})();
