import { clamp } from '../../../shared/app-kit.js';
import { mountStory, writeLabel } from '../../../shared/story.js';
import { EasternSea } from './tide.js';
import { SHELF } from './reef.js';
import { drawEastSea } from './scene.js';

// This first natural shoreline has several exposed shoulders and a deep cut.
// A fresh crossing draws a new bed. Retrying reproduces the wind and the slope.
const FIRST_BAY = 118;
function fly({ byId, canvas, notify, audio, complete, hold, record, start, running, reduced, invalidate }) {
  const buttons = { stone: byId('stone'), wood: byId('wood') };
  const journey = byId('journey');
  const progress = byId('progress');
  const gauge = byId('length').firstElementChild;
  let grip,sea,previous;

  function cancel() {
    grip = null;
    if (sea) sea.brake = 0;
    for (const button of Object.values(buttons)) button.classList.remove('held');
  }
  function prepare(seed = record().runs ? Date.now() : FIRST_BAY) {
    cancel();
    previous='';
    sea=new EasternSea(seed);
    sync();
  }

  function press(material,id,y=0) {
    if(grip)return;
    if(sea.flying) {
      sea.release();
    } else if(sea.launch(material)) {
      grip={id,y};
      canvas.focus({preventScroll:true});
    }
    sync();
  }
  function lift(id) {
    if(!grip || id!==grip.id)return;
    // A tap starts the same flight as a long press. A second tap releases it.
    if(sea.phaseTime>.23)sea.release();
    cancel();
    sync();
  }
  for(const [material,button] of Object.entries(buttons)) {
    hold(button,event=>press(material,event.pointerId,event.clientY),
      event=>lift(event.pointerId),cancel);
    button.addEventListener('pointermove',event=>{
      if(sea.flying && grip && event.pointerId===grip.id) {
        sea.brake=clamp((grip.y-event.clientY-8)/65,0,1);
      }
    });
  }
  canvas.onpointerdown=event=>{
    if(running() && event.button===0 && !grip && sea.flying)sea.release();
  };
  byId('retry').onclick=()=>start(sea.reef.seed);

  function cue() {
    const { phase, reef, load }=sea;
    if(phase==='perch') {
      if(!sea.trips)return '按住衔石，松手投向浅处。连石成堤';
      if(sea.notice && sea.phaseTime<4.5)return sea.notice;
      if(reef.canBridge)return '衔枝搭住两块露出水面的石头';
    }
    if(sea.flying) {
      const x=sea.path.end;
      if(x>SHELF[1])return grip?'越过浅滩了，松手折返':'越过浅滩了，点按折返';
      if(load==='wood')return reef.anchor(x)?'能搭住两头，投下':'瞄准两块石头之间';
      if(x>=SHELF[0] && !reef.inShallows(x))return '水深 · 等金圈移到浅处';
      if(sea.brake>.5)return grip?'迎风缓飞 · 松手投下':'迎风缓飞 · 点按投下';
      if(!grip)return '再点一下投下';
      if(sea.trips<3)return x<SHELF[0]?'等金圈出现 · 上滑缓飞':'金圈下是浅滩 · 上滑缓飞';
    }
    if(phase==='back') {
      if(!sea.splash.anchor)return sea.splash.wood?'树枝顺水漂走了':'石子落进了深海';
      if(sea.splash.wood)return '树枝搭住了两端';
    }
    if(phase==='tide')return sea.joined?'堤已合拢，等潮退':'涨潮了';
    return '';
  }

  function sync() {
    const {phase,flying,load,shelter}=sea;
    const held=Boolean(grip);
    const bridge=phase==='perch'&&sea.reef.canBridge;
    const key=[phase,load,held,bridge,shelter,sea.trips].join('/');
    if(previous!==key) {
      previous=key;
      for(const [name,button] of Object.entries(buttons)) {
        const active=flying&&load===name;
        button.disabled=!active&&(phase!=='perch'||(name==='wood'&&!bridge));
        button.classList.toggle('primary',active||(phase==='perch'&&(name==='wood')===bridge));
        writeLabel(button,active?held?'松手投下':'点按投下':name==='wood'?'衔枝':'衔石');
      }
      writeLabel(progress,`堤长 ${shelter}%`);
      gauge.style.width=shelter+'%';
      writeLabel(journey,phase==='tide'?'涨潮':`${sea.untilTide} 趟后潮至`);
    }
    const message=cue();
    if(byId('cue').textContent!==message)notify(message);
  }

  function sound(event) {
    if (audio.isMuted()) return;
    switch (event) {
      case 'cry':
        audio.tone({ freq: 760,endFreq: 1260,dur: 0.14,gain: 0.07 });
        audio.tone({ freq: 1370,endFreq: 890,dur: 0.22,gain: 0.05,delay: 0.12 });
        break;
      case 'tide':
      case 'wash':
        audio.noise({ filterFreq: 310,endFilterFreq: 1680,dur: 1.6,attack: 0.48,gain: 0.18 });
        break;
      case 'miss':
      case 'stone':
        audio.tone({ freq: 277,endFreq: 115,dur: 0.086, gain: 0.17 });
        audio.noise({ filterFreq: 1230,dur: 0.32,gain: 0.1 });
        if (event === 'stone') audio.arp([440,554],{ delay: 0.21,dur: 0.48,gain: 0.075,step: 0.11 });
        break;
      case 'shelter':
        audio.arp([294,370,440,587,660,880],{ dur: 1.2, step: 0.19, gain: 0.12 });
        break;
      case 'lock':
        audio.arp([440,659,880],{ dur: 0.58, step: 0.13, gain: 0.11 });
        break;
    }
  }
  return {
    maxDpr: 1.75,
    intro() { prepare(FIRST_BAY); },
    reset:prepare,
    summary: r=>r.runs?`护住 ${r.runs} 艘渔舟 · 最少往返 ${r.best} 趟`:'',
    retry:()=>sea.reef.seed,
    key(event,down) {
      const code=event.code;
      if(code==='ArrowUp' && sea.flying) {
        sea.brake=down?1:0;
        return true;
      }
      if(!['KeyA','KeyS','Space'].includes(code))return false;
      if(event.repeat)return true;
      if(down) {
        if(code==='Space'&&sea.flying) {
          cancel();
          sea.release();
        } else press(code==='KeyS'?'wood':'stone',code);
      } else lift(code);
      return true;
    },
    tick(dt) {
      const phase=sea.phase;
      sea.tick(dt);
      if(phase!==sea.phase)invalidate();
      if(!sea.flying && grip)cancel();
      while(sea.events.length)sound(sea.events.shift());
      if(sea.phase==='safe') {
        const wood=sea.reef.branches.length;
        complete({
          title:'潮退，石堤还在',
          text:wood?'树枝咬住两端的石头。浪过了，堤后的船还亮着灯。'
            :'石头挨着石头，挡住了潮头。堤外仍是一整片东海。',
          detail:`往返 ${sea.trips} 趟 · 石 ${sea.reef.stones.length} 颗 · 木 ${wood} 枝`,
          score:sea.trips,chapters:wood?1:2,next:Date.now(),action:'换浅滩',
        });
      }
    },
    cancel,
    paintInterval:()=>sea.phase==='perch'?(reduced?Infinity:1/24):0,
    paint(c,info){drawEastSea(c,sea,info);},
    sync,
  };
}

mountStory(fly);
