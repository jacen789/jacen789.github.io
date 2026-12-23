import { mountStory, writeLabel } from '../../../shared/story.js';
import { LOVERS, Meeting, nightSky } from './bridge.js';
import { crossingPoint, crossingAt, drawRiver } from './scene.js';

function meet({ byId,canvas,running,audio,notify,complete,reduced,invalidate,record,start }) {
  const leaders=[byId('herder'),byId('weaver')];
  const undo=byId('undo');
  const hint=byId('nudge');
  const spots=byId('crossings');
  const stars=[];
  let quietAfter=0;
  let game,frame;
  let motion=null;
  let cursor=-1;
  let options=[];
  let projection='';
  let inPlay=false;
  let dragging=null;
  let ghost=null;

  function prepare(sky) {
    game=new Meeting(sky);
    motion=null;
    projection='';
    quietAfter=0;
    invalidate();
  }
  function say(text, duration=0) {
    quietAfter=duration;
    notify(text);
  }
  function cue() {
    const who=LOVERS[game.active];
    if (game.met) return '隔河一年，今夜终于相见。';
    if (game.ended) return game.tooLate?'天亮前来不及了 · 撤回另选落脚点':'两边都不够搭桥了 · 撤回再试';
    const valid=options.filter(o=>o.can);
    if (game.guide) return `用 ${game.guide.cost} 只喜鹊，送${who}去发光的星`;
    if (!valid.length) return `${who}身边的鹊不够，先让${LOVERS[1-game.active]}走`;
    if (valid.some(o=>o.meet)) return `一步之遥 · 点${LOVERS[1-game.active]}脚下的星`;
    if (!game.history.length) return `从${who}拖到亮星 · 一只鹊托一步`;
    const {who:prev,cost}=game.last.move;
    return `${cost} 只鹊飞向${LOVERS[1-prev]} · 现在引${who}过桥`;
  }
  function placeButtons() {
    if (!frame || frame.focus || !inPlay || motion) return;
    for (const move of options) {
      const {x,y}=crossingPoint(frame,move);
      const button=stars[move.to];
      button.style.left=x+'px';
      button.style.top=y+'px';
      button.style.setProperty('--size',Math.max(44,Math.min(62,frame.height*.62))+'px');
    }
  }
  function showTime(left) {
    writeLabel(byId('until'),left?`天亮前 ${left} 步`:'天亮了');
    byId('ticks').style.setProperty('--remaining',(left/game.night.steps*100)+'%');
  }
  function sync(message='') {
    dragging=ghost=null;
    const moving=Boolean(motion);
    const state=motion?.journey.before??game.state;
    const current=motion?.journey.move.who??game.active;
    leaders.forEach((btn,i)=>{
      btn.disabled=moving||!game.moves.some(move=>move.who===i);
      writeLabel(btn.querySelector('b'),state.flock[i]+' 鹊');
      btn.setAttribute('aria-pressed',String(i===current));
    });
    undo.disabled=!game.history.length;
    undo.classList.toggle('available',!motion&&game.ended);
    hint.disabled=moving||game.ended;
    showTime(state.left);
    cursor=-1;
    options=game.ended||moving?[]:game.options();
    stars.forEach(btn=>{btn.hidden=true;});
    for(const move of options) {
      const {to,cost,can,meet}=move;
      const button=stars[to];
      button.hidden=false;
      button.disabled=!can;
      button.classList.toggle('faint',!can);
      button.classList.toggle('guided',game.guide?.to===to);
      button.classList.toggle('final',meet&&can);
      writeLabel(button,cost);
      const desc=meet?'与对方相会':`第 ${to} 颗星`;
      button.setAttribute('aria-label',`${LOVERS[current]}前往${desc}，需 ${cost} 只鹊${can?'':'，暂时不够'}`);
    }
    placeButtons();
    say(message||cue(),!moving&&!game.ended&&game.history.length?3.2:0);
    invalidate();
  }

  function choose(who) {
    if (!running()||motion||leaders[who].disabled||!game.choose(who)) return;
    audio.tone({freq:who===0?330:494,dur:.31,gain:.078});
    canvas.focus({preventScroll:true});
    sync();
  }
  function cross(to) {
    if (!running()||motion) return;
    const choice=options.find(o=>o.to===to);
    if (!choice) return;
    const result=game.cross(to);
    if(!result) return;
    canvas.focus({preventScroll:true});
    motion={journey:result,t:0,steps:0};
    const {who,cost}=result.move;
    audio.tone({freq:294,endFreq:392,dur:.28,gain:.055});
    sync(`${cost} 只喜鹊为${LOVERS[who]}搭桥 · 走 ${cost} 步`);
  }
  function takeBack() {
    if(!running()||!game.undo()) return;
    motion=null;
    audio.arp([587,440,330],{dur:.41,gain:.084,step:.077});
    canvas.focus({preventScroll:true});
    sync();
  }
  function nudge() {
    if(!running()||motion||game.ended) return;
    const clue=game.hint();
    sync(clue?'':'照这样走，天亮前赶不到了。先撤回一步');
    if (clue) {
      cursor=clue.to;
      stars[clue.to].focus({preventScroll:true});
    }
  }
  for(let i=1;i<=7;i++) {
    const button=document.createElement('button');
    button.type='button';
    button.className='crossing';
    button.hidden=true;
    button.dataset.island=i;
    button.onclick=()=>cross(i);
    button.onpointermove=e=>{
      if (e.pointerType!=='mouse' || !(e.movementX||e.movementY) || button.disabled) return;
      if (!dragging && !motion && running() && ghost?.move?.to!==i) preview(options.find(o=>o.to===i));
    };
    button.onpointerleave=()=>{
      if (ghost && !dragging) preview(null);
    };
    button.onfocus=()=>{
      if (!dragging && !motion && running() && !game.guide) preview(options.find(o=>o.to===i));
    };
    button.onblur=()=>{ if (ghost&&!dragging) preview(null); };
    spots.append(button);
    stars[i]=button;
  }
  leaders.forEach((button,i)=>{ button.onclick=()=>choose(i); });
  undo.onclick=takeBack;
  hint.onclick=()=>{
    byId('guide').close();
    nudge();
  };
  byId('replay').onclick=()=>start(game.night);

  function preview(move,point=null) {
    if (motion||!running()) return;
    ghost=move?{move}:point;
    if (move) {
      quietAfter=0;
      const who=LOVERS[game.active],other=LOVERS[1-game.active];
      const lack=move.cost-game.state.flock[game.active];
      notify(move.cost>game.state.left?'时间不够了，换一颗星'
        :lack>0?`${who}还差 ${lack} 只鹊 · 让${other}先走或换颗星`
        :move.meet?`最后 ${move.cost} 步 · 今夜相会`
        :move.cost===game.state.left?'过桥就天亮了 · 两人仍隔一程'
        :`给${other}送 ${move.cost} 只鹊 · 余 ${game.state.left-move.cost} 步`);
    } else say(point?'拖到亮星上，松手让喜鹊搭桥':cue(),point||!game.history.length?0:2.5);
    invalidate();
  }
  function pointFor(event) {
    const b=canvas.getBoundingClientRect();
    return {x:event.clientX-b.x,y:event.clientY-b.y};
  }
  canvas.onpointerdown=event=>{
    if (!running()||motion||dragging||game.ended||event.button!==0||!frame||frame.focus) return;
    const {x,y}=pointFor(event);
    const who=game.state.at.findIndex(k=>{
      const foot=frame.at[k];
      return Math.abs(foot.x-x)<Math.max(28,frame.height*.46)
        && y>=foot.y-frame.height-8 && y<=foot.y+25;
    });
    if (who<0 || leaders[who].disabled) return;
    event.preventDefault();
    choose(who);
    dragging={id:event.pointerId,x,y};
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove=event=>{
    if (dragging?.id!==event.pointerId) return;
    const point=pointFor(event);
    if (!ghost && Math.hypot(dragging.x-point.x,dragging.y-point.y)<6) return;
    preview(crossingAt(frame,options,point),point);
  };
  canvas.onpointerup=event=>{
    if(dragging?.id!==event.pointerId) return;
    const move=crossingAt(frame,options,pointFor(event));
    dragging=null;
    preview(null);
    if (move?.can) cross(move.to);
  };
  canvas.onlostpointercapture=canvas.onpointercancel=event=>{
    if (dragging?.id!==event.pointerId) return;
    dragging=null;
    preview(null);
  };

  function focusStep(step) {
    const list=options.filter(m=>m.can).map(m=>m.to).sort((a,b)=>a-b);
    if(!list.length) return;
    const current=list.indexOf(cursor);
    const i=current<0?(step===1?0:list.length-1):(current+step+list.length)%list.length;
    cursor=list[i];
    stars[cursor].focus({preventScroll:true});
  }

  return {
    maxDpr:1.75,
    intro() { inPlay=false; hint.hidden=true; prepare(nightSky(0)); },
    summary(record) {
      return record.runs?`已相会 ${record.runs} 次`:'';
    },
    retry:()=>game.night,
    reset(option) {
      inPlay=true;
      hint.hidden=false;
      prepare(option??nightSky(record().runs?Date.now():0));
      sync();
    },
    tick(dt) {
      if(!motion) {
        if (quietAfter>0 && (quietAfter-=dt)<=0) notify();
        return;
      }
      const prev=motion.t;
      const { who, cost }=motion.journey.move;
      motion.t=Math.min(1,motion.t+dt/(reduced?.66:1+cost*.26));
      const steps=Math.floor(Math.max(0,Math.min(1,(motion.t-.20)/.46))*cost);
      if (steps>motion.steps) {
        motion.steps=steps;
        showTime(motion.journey.before.left-steps);
        const note=[392,440,494,587,659,784,880][steps-1];
        audio.tone({freq:note*(who===1?1.12:1),dur:.33,gain:.057});
      }
      if(prev<.68&&motion.t>=.68) {
        audio.noise({filterFreq:1440,endFilterFreq:390,dur:.37,gain:.08});
        if(!game.met) notify(`鹊桥散开，飞去接${LOVERS[1-who]}`);
      }
      if(motion.t<1) return;
      motion=null;
      if(!game.met) {
        if(game.ended) audio.arp([494,392,330,247],{dur:.82,gain:.058,step:.15});
        else audio.tone({freq:330+cost*55,dur:.54,gain:.063});
        sync();
        return;
      }
      audio.arp([330,440,494,554,659,880],{dur:1.5,gain:.11,step:.19});
      inPlay=false;
      const free=game.state.left;
      hint.hidden=true;
      complete({
        title:'今夜，河汉也能渡',
        text:free===0?'最后一只喜鹊落下。天边露白，两只手刚好牵在一起。'
          :'喜鹊在脚下收起翅膀。天还没亮，他们可以多坐一会儿了。',
        detail:`搭桥 ${game.history.length} 次 · 余 ${free} 步天明`,
        action:'新一夜',
        score:free,chapters:1,next:nightSky(),
      });
    },
    key(event,down) {
      if (!down||event.repeat) return false;
      switch(event.code) {
        case 'KeyA': choose(0); break;
        case 'KeyD': choose(1); break;
        case 'KeyH': nudge(); break;
        case 'KeyZ': takeBack(); break;
        case 'ArrowRight': case 'ArrowUp': focusStep(1); break;
        case 'ArrowLeft': case 'ArrowDown': focusStep(-1); break;
        case 'Enter': case 'Space': if(cursor>0) cross(cursor); else focusStep(1); break;
        default:return false;
      }
      return true;
    },
    cancel(){
      if (dragging || ghost) {
        dragging=ghost=null;
        if (inPlay && !motion) notify(cue());
        invalidate();
      }
    },
    paintInterval:()=>motion?0:reduced?Infinity:1/24,
    paint(c,info) {
      frame=drawRiver(c,info,game,motion,ghost);
      const key=info.mode+'/'+info.width+'/'+info.height+'/'+game.night.seed;
      if (key!==projection) {
        projection=key;
        placeButtons();
      }
    },
  };
}

mountStory(meet);
