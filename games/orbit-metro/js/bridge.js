import { createRngToolkit } from '../../../shared/rng.js';

export const LOVERS = ['牛郎', '织女'];

// The first and last points are the two distant banks. Only the stars between
// them can hold a crossing. Distances are fixed in river space across rotations.
export function birdsFor(night, from, to) {
  const dx = (to-from)*1.48;
  const dy = (night.stars[to]-night.stars[from])*2.66;
  return Math.ceil(Math.hypot(dx,dy));
}

export function startState(night) {
  return { at: [0,night.stars.length-1], flock: [...night.birds], left: night.steps };
}

export function possibilities(night, state, who) {
  const [a,b] = state.at;
  if (a === b || state.left <= 0 || (who !== 0 && who !== 1)) return [];
  const moves = [];
  const dir = who === 0 ? 1 : -1;
  for (let to = state.at[who] + dir; to >= a && to <= b; to += dir) {
    if (to === 0 || to === night.stars.length-1) continue;
    const cost = birdsFor(night,state.at[who],to);
    if (cost > night.birds[0]+night.birds[1]) continue;
    moves.push({ who, to, cost, can: cost <= state.flock[who] && cost <= state.left, meet: to === state.at[1-who] });
  }
  return moves;
}

function after(state,{ who, to, cost }) {
  const following = { at: [...state.at], flock: [...state.flock], left: state.left-cost };
  following.at[who] = to;
  following.flock[who] -= cost;
  following.flock[1-who] += cost;
  return following;
}

export function possibleMoves(night,state) {
  return [0,1].flatMap(who=>possibilities(night,state,who)).filter(move=>move.can);
}

// The search uses exactly the live crossing rules. A hint reveals only the
// next bridge, never plays for the visitor, and never consumes a turn.
export function shortest(night, start = startState(night)) {
  // Every crossing reduces the number of unvisited stars between the two
  // travellers. The search is acyclic. Compare footsteps, not bridge count.
  function earliest(state) {
    if (state.at[0]===state.at[1]) return { left:state.left, path:[] };
    let best=null;
    for (const move of possibleMoves(night,state)) {
      const next=earliest(after(state,move));
      if (!next || (best && next.left<=best.left)) continue;
      best={ left:next.left, path:[move,...next.path] };
    }
    return best;
  }
  return earliest(start)?.path??null;
}

// Reject one-answer positions. Among the available lines there must be
// different successful first moves, different meeting places, room to arrive
// earlier, and a real risk of losing the night. No stored route is played back.
function openRiver(night) {
  const first = new Set();
  const places = new Set();
  const light = new Set();
  let late=false;
  const enough=()=>first.size>1 && places.size>1 && light.size>1 && late;
  function visit(state,source) {
    if (state.at[0]===state.at[1]) {
      first.add(source);
      places.add(state.at[0]);
      light.add(state.left);
    } else {
      const moves=possibleMoves(night,state);
      if (!moves.length) late=true;
      for (const move of moves) {
        visit(after(state,move), source??move);
        if (enough()) return;
      }
    }
  }
  visit(startState(night),null);
  return enough();
}

export function nightSky(seed = Date.now()) {
  const first={ stars:[0,.75,-.75,.75,-.75,.75,-.75,0], birds:[4,3], steps:13, seed };
  if (seed===0) return first;
  const random=createRngToolkit(seed);
  const lanes=Array.from({length:17},(_,i)=>(i-8)/8);
  for (let attempt=0;attempt<80;attempt++) {
    const stars=[0];
    const span=random.pick([7,8,8]);
    for (let j=1;j<span;j++) {
      const can=lanes.filter(v=>Math.abs(v-stars[j-1])>=.68 && (j!==span-1 || Math.abs(v)>=.68));
      stars.push(random.pick(can));
    }
    stars.push(0);
    const birds=random.pick([[3,3],[4,3],[3,4],[2,5],[5,2]]);
    const night={ stars, birds, steps:span*(birds[0]+birds[1]), seed };
    // With three legal openings, someone has a choice of destinations,
    // even on a night where the other person must wait for the birds.
    if (possibleMoves(night,startState(night)).length<3) continue;
    const best=shortest(night);
    if (!best || best.length>5 || best.length<3) continue;
    night.steps=best.reduce((n,move)=>n+move.cost,0)+1;
    if (openRiver(night)) return night;
  }
  return first;
}

export class Meeting {
  constructor(night = nightSky()) {
    this.night = night;
    this.state = startState(night);
    this.history = [];
    this.guide = null;
    this.selectAvailable(0);
  }
  get met() { return this.state.at[0] === this.state.at[1]; }
  get ended() { return this.met || !this.state.left || !this.moves.length; }
  get last() { return this.history[this.history.length - 1]; }
  get tooLate() {
    return this.ended && !this.met && (this.state.left===0 ||
      possibleMoves(this.night,{...this.state,left:Infinity}).length>0);
  }

  selectAvailable(prefer) {
    this.moves = possibleMoves(this.night,this.state);
    this.active = this.moves.some(m=>m.who===prefer) ? prefer : (this.moves[0]?.who ?? prefer);
  }
  options() { return possibilities(this.night,this.state,this.active); }
  choose(who) {
    if ((who!==0 && who!==1) || this.ended) return false;
    this.active = who;
    this.guide = null;
    return true;
  }
  cross(to) {
    const move = this.moves.find(m=>m.who===this.active && m.to===to);
    if (!move) return null;
    const record = { move, before: this.state, from: this.state.at[move.who] };
    this.history.push(record);
    this.state = after(this.state,move);
    this.guide = null;
    this.selectAvailable(1-move.who);
    return record;
  }
  undo() {
    const last = this.history.pop();
    if (!last) return false;
    this.state = last.before;
    this.guide = null;
    this.selectAvailable(last.move.who);
    return true;
  }
  hint() {
    this.guide = shortest(this.night,this.state)?.[0] ?? null;
    if (this.guide) this.active = this.guide.who;
    return this.guide;
  }
}
