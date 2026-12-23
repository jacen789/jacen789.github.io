import { clamp } from '../../../shared/app-kit.js';
import { mountStory, writeLabel } from '../../../shared/story.js';
import { HEIGHT, ROLES, SEA, STONE, WIDTH, GOAL, Flood, index } from './flood.js';
import { drawBasin } from './scene.js';

function tame({ byId,canvas,complete,notify,running,start,record,reduced,audio,invalidate }) {
  const roles=[...document.querySelectorAll('[data-role]')];
  const undo=byId('undo');
  const pour=byId('pour');
  const amount=byId('amount');
  const bar=byId('gauge').firstElementChild;
  const alternate=byId('alternate');
  const target=Math.round(GOAL*100);
  byId('gauge').style.setProperty('--goal',target+'%');
  const pen={ x:0,y:0,trace:[],show:false,down:false,fade:0 };
  let game,frame;
  let pointer=null;
  let fast=false;
  let notice=0;
  let alert='';
  let stateKey='';

  function tell(text='',duration=0) {
    notice=duration;
    notify(text);
  }
  function sync() {
    const progress=Math.floor(game.fraction*100);
    const remaining=game.budget[game.role];
    const key=[game.phase,game.role,remaining,progress,game.history.length,fast,pen.down].join('/');
    if(key===stateKey) return;
    stateKey=key;
    const flow=game.flowing;
    const compact=flow?'退水，保留河道':'撤回上一笔';
    undo.disabled=pen.down || (!flow&&!game.canUndo);
    byId('drain').hidden=!flow;
    undo.setAttribute('aria-label',compact);
    undo.title=compact+' (Z)';
    const label=!flow?'放水':fast?'常速':'加速';
    writeLabel(pour,label);
    pour.title=label+' (F)';
    pour.disabled=pen.down;
    roles.forEach((btn,i)=>{
      btn.setAttribute('aria-pressed',String(i===game.role));
      const ratio=game.budget[i]/ROLES[i].capacity;
      btn.querySelector('i').style.transform='scaleX('+ratio+')';
      btn.disabled=pen.down||game.budget[i]===0;
      btn.title=ROLES[i].name+' · '+ROLES[i].act+' · 余力 '+Math.ceil(ratio*100)+'% ('+(i+1)+')';
    });
    writeLabel(amount,flow?`入海 ${progress}% / ${target}%`:`保两村 · 入海 ${target}%`);
    bar.style.width=progress+'%';
  }
  function resetPen() {
    pointer=null;
    pen.down=false;
    pen.trace=[];
    pen.fade=0;
    pen.show=false;
    pen.x=game.land.source.x;
    pen.y=game.land.source.y;
  }
  function choose(role,focus=true) {
    if(!running()||pen.down||!game.budget[role]||!game.select(role))return;
    audio.tone({freq:[392,294,440][role],dur:.29,gain:.078});
    pen.fade=0;
    if(focus)canvas.focus({preventScroll:true});
    tell(['顺着软土拖，山石可交给大禹','沿村外拖动，垒起一道泥堤','在青灰色岩脊上拖动，凿开缺口'][role],2.15);
    sync();invalidate();
  }
  roles.forEach((btn,i)=>{btn.onclick=()=>choose(i);});

  function draw(x,y,first=false) {
    if(!running()||(!game.stroke&&!first))return;
    pen.x=clamp(x,0,WIDTH-1);
    pen.y=clamp(y,0,HEIGHT-1);
    if(first) {
      pen.down=true;
      pen.trace=[];
      pen.atStart=game.budget[game.role];
      pen.rock=false;
      tell();
    }
    const k=game.land.kind[index(Math.round(pen.x),Math.round(pen.y))];
    if (k===STONE) pen.rock=true;
    const changed=first?game.begin(pen.x,pen.y):game.line(pen.x,pen.y);
    const last=pen.trace[pen.trace.length - 1];
    if(!last||Math.hypot(last.x-pen.x,last.y-pen.y)>.61) {
      pen.trace.push({x:pen.x,y:pen.y});
      if(pen.trace.length>25) pen.trace.shift();
    }
    if(changed && !audio.isMuted() && audio.throttle('brush',85)){
      if(game.role===2){
        audio.tone({freq:608,endFreq:290,dur:.16,gain:.077});
        audio.noise({filterFreq:2700,dur:.15,gain:.1});
      } else {
        audio.noise({filterFreq:game.role===0?1080:560,endFilterFreq:270,dur:.19,gain:.16});
      }
    }
    sync();invalidate();
  }
  function stop(cancelled=false) {
    if(!pen.down)return;
    game.stop();
    pointer=null;
    pen.down=false;
    pen.fade=cancelled||reduced?0:.5;
    const {role}=game;
    if(!cancelled){
      const used=pen.atStart-game.budget[role];
      if(!game.budget[role]) tell(game.tool.name+'已尽力 · 可撤回或换人',2.6);
      else if(role===0&&pen.rock)tell('碰到石脊了 · 可换大禹凿开',3.1);
      else if(!used)tell(role===2?'禹只能凿开青灰色的山石':role===0?'在草地或泥堤上开河':'沿着村外的低地筑堤',2);
      else if(game.history.length===1)tell('接通海边后放水，看看水往哪里流',2.7);
      if(used)audio.arp([330,392,494].slice(0,role===2?3:2),{step:.066,dur:.35,gain:.065});
    }
    sync();invalidate();
  }

  function undoWork() {
    if(!running()||pen.down)return;
    if(game.flowing){
      game.rewind();
      alert='';fast=false;
      tell('河道还在 · 可以改道或重新放水',2.45);
    } else if(game.undo()){
      pen.fade=0;
      tell('已撤回上一笔',1.1);
    } else return;
    audio.tone({freq:414,endFreq:277,dur:.24,gain:.07});
    canvas.focus({preventScroll:true});
    sync();invalidate();
  }
  function testFlood() {
    if(!running()||pen.down)return;
    canvas.focus({preventScroll:true});
    if(game.planning){
      game.release();
      alert='';fast=false;
      tell('水涨时也能抢险 · 退水保留河道',2.45);
      audio.noise({filterFreq:460,endFilterFreq:1280,dur:1.55,attack:.43,gain:.19});
    } else {
      fast=!fast;
      tell(fast?'水流加速':'恢复常速',1);
    }
    sync();invalidate();
  }
  undo.onclick=undoWork;
  pour.onclick=testFlood;
  alternate.onclick=()=>start(game.succeeded?{keep:true}:{seed:Date.now()});

  function point(event) {
    const box=canvas.getBoundingClientRect();
    const pos=frame.toLand(event.clientX-box.x,event.clientY-box.y);
    // Browsers round pointer coordinates differently. Centre the brush on
    // the cell under it, just like the keyboard, then sweep between samples.
    return {x:Math.round(pos.x),y:Math.round(pos.y)};
  }
  canvas.onpointerdown=event=>{
    if(!running()||!frame||pen.down||event.button!==0)return;
    const p=point(event);
    if(p.x< -2 || p.x>WIDTH+2 || p.y< -2 || p.y>HEIGHT+2)return;
    event.preventDefault();
    canvas.focus({preventScroll:true});
    pointer=event.pointerId;
    canvas.setPointerCapture(pointer);
    pen.show=false;
    draw(p.x,p.y,true);
  };
  canvas.onpointermove=event=>{
    if(pointer!==event.pointerId||!running()||!frame)return;
    const p=point(event);draw(p.x,p.y);
  };
  canvas.onpointerup=event=>{
    if(pointer!==event.pointerId||!running())return;
    const p=point(event);
    draw(p.x,p.y);stop();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=event=>{
    if(event.pointerId===pointer)stop(true);
  };
  function settle() {
    const success=game.succeeded;
    const pct=Math.floor(game.fraction*100);
    let title='大水入海，两村无恙';
    let explanation='山口的水退了，田埂和屋顶又露出晨光。';
    if(!game.safe) {
      title=game.wettest.name+'没能守住';
      explanation='水在村边越积越深。把河床拓宽，或在来水一侧筑堤。';
    } else if(!success){
      title='水还困在山间';
      explanation='两村仍在。看看积水前方的石脊和泥堤，给河道再开一个口。';
    }
    audio.arp(success?[294,370,440,587,740]:[392,330,294,196],{dur:1.16,gain:.083,step:.18});
    writeLabel(alternate,success?'再试':'换河谷');
    complete({
      title,text:explanation,
      detail:`入海 ${pct}% · ${game.land.villages.filter(t=>t.damage<1).length} 村平安 · 落笔 ${game.history.length} 次`,
      score:pct,save:success,chapters:1,
      action:success?'换河谷':'改河再试',next:success?{seed:Date.now()}:{keep:true},
    });
  }
  return {
    maxDpr:1.6,
    intro(){ game=new Flood();resetPen(); },
    summary:s=>s.runs?`守住两村 ${s.runs} 次 · 最多引水入海 ${s.best}%`:'',
    retry:()=>({seed:game.land.seed}),
    reset(option) {
      if(option?.keep)game.rewind();
      else game=new Flood(option?.seed??(record().runs?Date.now():0));
      const available=game.budget.findIndex(v=>v>0);
      if(!game.budget[game.role]&&available>=0)game.select(available);
      resetPen();
      fast=false;alert='';stateKey='';
      tell(option?.keep?'保留上一次的河床 · 可撤回或补画':'从洪口往海边拖动，划开一条水路',option?.keep?3.2:0);
      sync();
    },
    tick(dt) {
      if(notice>0&&(notice-=dt)<=0)tell();
      if(pen.fade>0){pen.fade=Math.max(0,pen.fade-dt);invalidate();}
      if(!game.flowing)return;
      game.tick(dt*(pen.down?.32:fast?3:1));
      if(!game.flowing){settle();return;}
      const village=game.wettest;
      if(village.damage>.32&&alert!==village.name){
        alert=village.name;
        tell(village.name+'进水了 · 去村外筑堤或分流',2.35);
        audio.arp([494,392],{step:.15,dur:.41,gain:.094});
      }
    },
    sync,
    key(event,down) {
      const code=event.code;
      if(!down) {
        if(code==='Space'&&pointer===null)stop();
        return code==='Space';
      }
      if(pointer!==null)return false;
      if(code.startsWith('Arrow') && frame) {
        const f=frame.portrait;
        const horizontal=Number(code==='ArrowRight')-Number(code==='ArrowLeft');
        const vertical=Number(code==='ArrowDown')-Number(code==='ArrowUp');
        pen.x=clamp(pen.x+(f?vertical:horizontal),0,SEA);
        pen.y=clamp(pen.y+(f?-horizontal:vertical),0,HEIGHT-1);
        pen.show=true;
        if(pen.down)draw(pen.x,pen.y);
        invalidate();
        return true;
      }
      if(event.repeat)return code==='Space';
      if(code==='Space'){pen.show=true;draw(pen.x,pen.y,true);}
      else if(/^Digit[123]$/.test(code))choose(Number(code.slice(-1))-1);
      else if(code==='KeyZ')undoWork();
      else if(code==='KeyF')testFlood();
      else return false;
      return true;
    },
    cancel(){stop(true);},
    paintInterval:()=>game.flowing||pen.down?0:reduced?Infinity:1/18,
    paint(c,view){ frame=drawBasin(c,view,game,pen); },
  };
}

mountStory(tame);
