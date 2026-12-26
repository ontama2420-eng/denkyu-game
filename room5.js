// ROOM5の素材名・判定・仮秒数・操作制限を設定する。
(() => {
  const path='assets/room5/',key={enabled:true,color:'#00FF00',similarity:.12,smoothness:.08,spill:.9};
  const floor=[180,1230,380,620],top=[1770,350,380,620],notesHit=[320,860,430,360],ropeHit=[2240,750,260,600],cap=[1810,890,330,110],lamp=[1160,100,520,500],notesArea=[200,760,1370,1120],ropeArea=[2160,400,390,1080];
  const video=(name,duration,loop,rect,visual,extra={})=>({label:name+'.mp4',src:path+name+'.mp4',duration,loop,chromaKey:key,room5Visual:visual,fallback:{placeholder:{rect,color:'transparent'}},...extra});
  const image=(name,rect,visual)=>({label:name+'.png',src:path+name+'.png',kind:'image',room5Visual:visual,fallback:{kind:'image',placeholder:{rect,color:'transparent'}}});
  const actor=(mode,rect=floor)=>({type:'bulb',mode,rect});
  const clips={
    enter:video('入室',2.5,false,floor,actor('enter')),
    floorWait:video('床で待機',1.5,true,floor,actor('floor')),
    wave:video('床で手を振る',1.4,false,floor,actor('wave')),
    tarzan:video('ターザンで移動',2.4,false,floor,actor('tarzan'),{fallback:{placeholder:{rect:floor,color:'transparent'},motionTo:top}}),
    topWait:video('香水瓶上で待機',1.5,true,top,actor('top',top)),
    takeCap:video('香水瓶の蓋を取る',2.2,false,top,actor('takeCap',top),{layerCues:[{time:1.1,hide:'cap'}]}),
    holdWait:video('蓋を持って待機',1.5,true,top,actor('holding',top)),
    peek:video('足元をのぞく',1.6,false,top,actor('peek',top)),
    jump:video('付箋の山に降りる',2.4,false,top,actor('jump',top),{fallback:{placeholder:{rect:top,color:'transparent'},motionTo:[1100,1250,380,620]}}),
    lightLeft:video('左側',1.8,true,[0,0,2728,2048],{type:'background',mode:'left'},{chromaKey:undefined}),
    lightToRight:video('右に動く',1.8,false,[0,0,2728,2048],{type:'background',mode:'movingRight'},{chromaKey:undefined}),
    lightRight:video('右側',1.8,true,[0,0,2728,2048],{type:'background',mode:'right'},{chromaKey:undefined}),
    lightToLeft:video('左に動く',1.8,false,[0,0,2728,2048],{type:'background',mode:'movingLeft'},{chromaKey:undefined}),
    notesInitial:image('付箋初期',notesArea,{type:'notes',count:0}),
    ropeInitial:image('ひも初期',ropeArea,{type:'rope',mode:'tied'}),
    ropeUntie:video('ひもほどける',1.6,false,ropeArea,{type:'rope',mode:'untying'}),
    ropeUntied:image('ひもほどけた後',ropeArea,{type:'rope',mode:'untied'}),
    capInitial:image('香水瓶の蓋',cap,{type:'cap'}),
  };
  for(let n=1;n<=4;n++){
    clips['peel'+n]=video('付箋を剥がす'+n,1.5,false,notesArea,{type:'notes',count:n,peeling:true});
    clips['notesStill'+n]=image('付箋'+n+'枚',notesArea,{type:'notes',count:n});
  }
  ROOMS.room5={
    engine:'layers',controller:'room5',initial:'entering',next:'room6',debug:true,
    audio:{bgm:null,ambience:[],sounds:{}},clips,
    layers:[{id:'background',z:0},{id:'rope',z:10},{id:'notes',z:20},{id:'cap',z:30},{id:'bulb',z:40}],
    targets:{lamp:{label:'デスクライト',rect:lamp},notes:{label:'付箋',rect:notesHit,masked:true},rope:{label:'ひも',rect:ropeHit,masked:true},bulb:{label:'電球君',rect:floor},bulbTop:{label:'香水瓶上の電球君',rect:top}},
    variables:{light:'left',direction:'left',notesCount:0,notes:'idle',rope:'tied',position:'floor',bulb:'entering',capTaken:false,capVisible:true,tarzanUsed:false,clear:'notStarted'},
    // 一時的な操作制限はここで調整する。進行済みの状態はリセットしない。
    controls:{blockAllWhileLightMoves:true,blockLampDuring:['tarzan','takingCap','jumping'],blockPropsDuring:['tarzan','takingCap','jumping']},
    notesHoldMode:'frame',ropeAfterTarzan:'untied',
    lightMask:{data:ROOM5_MASKS,layers:['notes','rope','cap'],ranges:{notes:[notesArea],rope:[ropeArea],cap:[cap]}},
    states:{
      entering:{layers:{background:'lightLeft',rope:'ropeInitial',notes:'notesInitial',cap:'capInitial',bulb:'enter'}},
      playing:{layers:{bulb:'floorWait'}},
      jumping:{layers:{bulb:'jump'},terminal:true},
    },
  };
})();
