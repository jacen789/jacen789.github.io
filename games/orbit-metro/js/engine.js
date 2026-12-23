import { buildRoutingCache, hasRouteBetween } from './routing.js';
/**
 * 《星河调度 · STAR TRANSIT》纯核心游戏引擎
 * 100% 无 DOM / Canvas / Browser 依赖，可在 Node.js 中直接导入、模拟与单测。
 */

import {
  LINE_PALETTE,
  STATION_SHAPES,
  SHAPE_MAP,
  WEEKLY_UPGRADES,
  UPGRADE_MAP,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  WORLD_CENTER,
  getMapById,
  getDailyKey,
  getDailyMapId,
  createRng,
  distance,
  isPointInWater,
  computeOctilinearPoints,
  countEdgeWaterCrossings,
  getPolylineWaterCrossings,
  measurePolyline,
  samplePolyline,
} from './maps.js';

export const SECONDS_PER_DAY = 4.0;
export const DAYS_PER_WEEK = 7;
export const STANDARD_CAPACITY = 6;
export const INTERCHANGE_CAPACITY = 12;
export const OVERCROWD_LIMIT = 18.0;
export const BASE_TRAIN_SPEED = 118;
export const EXPRESS_SPEED_MULTIPLIER = 1.65;
export const TRAIN_BASE_CAPACITY = 6;
export const CARRIAGE_BONUS_CAPACITY = 6;
export const MAX_CARRIAGES_PER_TRAIN = 3;
export const MAX_STATIONS = 38;
export const DAY_NAMES = Object.freeze(['周一', '周二', '周三', '周四', '周五', '周六', '周日']);

export { getDailyKey, getDailyMapId };

function getTrainCapacity(train) {
  return TRAIN_BASE_CAPACITY + train.carriages * CARRIAGE_BONUS_CAPACITY;
}

export class OrbitMetroGame {
  constructor(options = {}) {
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
    this._pendingEvents = [];
    this.map = getMapById('orbital');
    this.mode = 'classic';
    this.seed = 'orbit-metro-default';
    this.dailyKey = null;
    this.rng = createRng(this.seed);

    this.phase = 'menu'; // 'menu' | 'playing' | 'draft' | 'gameover'
    this.paused = false;
    this.speed = 1; // 1 | 2
    this.elapsedTime = 0;
    this.day = 1;
    this.week = 1;
    this.dayProgress = 0;

    this.score = 0;
    this.weeklyDelivered = 0;
    this.connectedWeeks = 0;
    this.peakPassengersPerMinute = 0;
    this.clutchSaves = 0;
    this.totalConnectionsEver = 0;
    this.activeLineId = 0;
    this.failedStationId = null;
    this.usedAi = false;

    this.stations = [];
    this.lines = [];
    this.totalLocomotives = 3;
    this.totalExpressTrains = 0;
    this.totalCarriages = 0;
    this.totalTunnels = 3;

    this.weeklyDraft = null;
    this.activeHint = null;

    this._nextStationId = 1;
    this._nextPassengerId = 1;
    this._nextTrainId = 1;
    this._stationSpawnTimer = 9.5;
    this._passengerSpawnTimer = 1.4;
    this._networkVersion = 0;
    this._routingCacheVersion = -1;
    this._routingCache = null;
    this._overcrowdWarnCooldown = new Map();

    // 供 UI / 渲染器展示的瞬时飘字与冲击波（由引擎按 dt 自动衰减）
    this.effects = [];
  }

  // ==========================================================================
  // 生命周期与事件系统
  // ==========================================================================

  _emit(type, payload = {}) {
    const evt = { type, ...payload };
    this._pendingEvents.push(evt);
    if (this.onEvent) {
      this.onEvent(evt);
    }
  }

  consumeEvents() {
    const out = this._pendingEvents;
    this._pendingEvents = [];
    return out;
  }

  /**
   * 启动新一局星河调度运营
   * @param {{ mapId?: string, mode?: 'classic'|'daily', seed?: string|number, date?: Date }} config
   */
  start(config = {}) {
    const mode = config.mode === 'daily' ? 'daily' : 'classic';
    const dailyKey = mode === 'daily' ? getDailyKey(config.date || new Date()) : null;
    const resolvedMapId = config.mapId || (mode === 'daily' ? getDailyMapId(config.date || new Date()) : 'orbital');
    const map = getMapById(resolvedMapId);
    const seed = config.seed !== undefined
      ? config.seed
      : (mode === 'daily' ? `${dailyKey}:${map.id}` : `classic-${map.id}-${Date.now()}`);

    this.map = map;
    this.mode = mode;
    this.dailyKey = dailyKey;
    this.seed = seed;
    this.rng = createRng(seed);

    this.phase = 'playing';
    this.paused = false;
    this.speed = 1;
    this.elapsedTime = 0;
    this.day = 1;
    this.week = 1;
    this.dayProgress = 0;

    this.score = 0;
    this.weeklyDelivered = 0;
    this.connectedWeeks = 0;
    this.peakPassengersPerMinute = 0;
    this.clutchSaves = 0;
    this.totalConnectionsEver = 0;
    this.activeLineId = 0;
    this.failedStationId = null;
    this.usedAi = false;

    this.stations = [];
    this.effects = [];
    this.weeklyDraft = null;
    this.activeHint = null;
    this._pendingEvents = [];
    this._overcrowdWarnCooldown.clear();

    this._nextStationId = 1;
    this._nextPassengerId = 1;
    this._nextTrainId = 1;

    this.totalLocomotives = map.startingTrains;
    this.totalExpressTrains = 0;
    this.totalCarriages = 0;
    this.totalTunnels = map.startingTunnels;

    this.lines = LINE_PALETTE.map((palette, idx) => ({
      id: idx,
      name: palette.name,
      shortName: palette.shortName,
      color: palette.color,
      glow: palette.glow,
      dark: palette.dark,
      unlocked: idx < map.startingLines,
      stationIds: [],
      isLoop: false,
      segments: [],
      tunnelsUsed: 0,
      trains: [],
    }));

    // 开局即投放 3 座初始几何站点（圆、三角、方），玩家 1 秒即可开始连线
    for (const preset of map.initialStations) {
      const jitterX = this.rng.range(-18, 18);
      const jitterY = this.rng.range(-14, 14);
      let x = Math.max(120, Math.min(WORLD_WIDTH - 120, preset.x + jitterX));
      let y = Math.max(110, Math.min(WORLD_HEIGHT - 110, preset.y + jitterY));
      if (isPointInWater({ x, y }, map, 34)) {
        x = preset.x;
        y = preset.y;
      }
      this._createStation(preset.shape, x, y, true);
    }

    // 初始投放 2 位候车乘客，确保连上第一条线即刻有车发运、产生得分反馈
    if (this.stations.length >= 3) {
      this._addPassengerToStation(this.stations[0], this.stations[1].shape);
      this._addPassengerToStation(this.stations[1], this.stations[2].shape);
    }

    this._stationSpawnTimer = 9.0 * map.stationIntervalMultiplier;
    this._passengerSpawnTimer = 1.6;
    this._invalidateNetwork();

    this._emit('game_started', {
      mapId: map.id,
      mode: this.mode,
      seed: this.seed,
    });
    return this.getSnapshot();
  }

  // ==========================================================================
  // 资源统计（从实时线路派生，永不漂移或泄漏）
  // ==========================================================================

  get unlockedLineCount() {
    return this.lines.filter((l) => l.unlocked).length;
  }

  get usedTunnels() {
    let sum = 0;
    for (const line of this.lines) sum += line.tunnelsUsed;
    return sum;
  }

  get availableTunnels() {
    return Math.max(0, this.totalTunnels - this.usedTunnels);
  }

  get deployedRegularTrains() {
    let count = 0;
    for (const line of this.lines) {
      for (const t of line.trains) {
        if (!t.isExpress) count += 1;
      }
    }
    return count;
  }

  get deployedExpressTrains() {
    let count = 0;
    for (const line of this.lines) {
      for (const t of line.trains) {
        if (t.isExpress) count += 1;
      }
    }
    return count;
  }

  get deployedCarriages() {
    let count = 0;
    for (const line of this.lines) {
      for (const t of line.trains) {
        count += t.carriages;
      }
    }
    return count;
  }

  get availableRegularTrains() {
    return Math.max(0, this.totalLocomotives - this.deployedRegularTrains);
  }

  get availableExpressTrains() {
    return Math.max(0, this.totalExpressTrains - this.deployedExpressTrains);
  }

  get availableTrains() {
    return this.availableRegularTrains + this.availableExpressTrains;
  }

  get availableCarriages() {
    return Math.max(0, this.totalCarriages - this.deployedCarriages);
  }

  getStation(stationId) {
    return this.stations.find((s) => s.id === stationId) || null;
  }

  getLine(lineId) {
    return this.lines[lineId] || null;
  }

  // ==========================================================================
  // 控制：暂停、调速、线路选择
  // ==========================================================================

  setPaused(paused) {
    if (this.phase !== 'playing') return this.paused;
    this.paused = Boolean(paused);
    this._emit('pause_changed', { paused: this.paused });
    return this.paused;
  }

  togglePause() {
    return this.setPaused(!this.paused);
  }

  setSpeed(speed) {
    this.speed = speed >= 2 ? 2 : 1;
    this._emit('speed_changed', { speed: this.speed });
    return this.speed;
  }

  toggleSpeed() {
    return this.setSpeed(this.speed === 1 ? 2 : 1);
  }

  selectLine(lineId) {
    const line = this.getLine(lineId);
    if (!line || !line.unlocked) return false;
    this.activeLineId = line.id;
    return true;
  }

  // ==========================================================================
  // 站点创建与有机扩张生成
  // ==========================================================================

  _createStation(shape, x, y, initial = false) {
    const station = {
      id: this._nextStationId++,
      shape,
      x: Math.round(x),
      y: Math.round(y),
      isInterchange: false,
      capacity: STANDARD_CAPACITY,
      passengers: [],
      overcrowdTimer: 0,
      overcrowdRatio: 0,
      wasCritical: false,
      spawnAge: initial ? 1.0 : 0,
      pulse: initial ? 0 : 1.0,
    };
    this.stations.push(station);
    if (!initial) {
      this._emit('station_spawned', {
        stationId: station.id,
        shape: station.shape,
        x: station.x,
        y: station.y,
      });
      this._addEffect('ripple', station.x, station.y, { color: '#38bdf8', radius: 44, duration: 0.9 });
    }
    return station;
  }

  _pickNextStationShape() {
    const existingShapes = new Set(this.stations.map((s) => s.shape));
    const count = this.stations.length;

    // 里程碑保底投放稀有站点，确保中后期形成精彩的换乘枢纽格局
    if (count >= 5 && this.day >= 4 && !existingShapes.has('diamond')) return 'diamond';
    if (count >= 9 && this.day >= 9 && !existingShapes.has('star')) return 'star';
    if (count >= 14 && this.day >= 15 && !existingShapes.has('cross')) return 'cross';

    const unlocked = STATION_SHAPES.filter((s) => this.day >= s.unlockDay);
    // 防止同一种稀有形状泛滥（限制稀有形状占比）
    const weighted = unlocked.map((s) => {
      const currentCount = this.stations.filter((st) => st.shape === s.id).length;
      let w = s.weight;
      if (s.rarity === 'rare' && currentCount >= 2) {
        w = Math.max(1, Math.floor(w * 0.25));
      } else if (s.rarity === 'uncommon' && currentCount >= 4) {
        w = Math.max(3, Math.floor(w * 0.5));
      }
      return { id: s.id, w };
    });

    const total = weighted.reduce((acc, item) => acc + item.w, 0);
    let roll = this.rng.next() * total;
    for (const item of weighted) {
      roll -= item.w;
      if (roll <= 0) return item.id;
    }
    return 'circle';
  }

  _spawnNewStation() {
    if (this.stations.length >= MAX_STATIONS) return null;

    const expansionFactor = Math.min(1, 0.42 + this.stations.length * 0.045);
    const maxRx = 490 * expansionFactor;
    const maxRy = 290 * expansionFactor;
    const marginX = 95;
    const marginY = 92;
    const minDist = this.stations.length > 22 ? 78 : 94;

    // 第 4 站优先落在水系另一侧，尽早引入跨河规划乐趣
    const preferCrossWater = this.stations.length === 3 || this.stations.length === 4;
    const firstStation = this.stations[0];

    let bestCandidate = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 90; attempt += 1) {
      const angle = this.rng.next() * Math.PI * 2;
      const radScale = Math.sqrt(this.rng.next());
      const x = Math.max(
        marginX,
        Math.min(WORLD_WIDTH - marginX, WORLD_CENTER.x + Math.cos(angle) * maxRx * radScale)
      );
      const y = Math.max(
        marginY,
        Math.min(WORLD_HEIGHT - marginY, WORLD_CENTER.y + Math.sin(angle) * maxRy * radScale)
      );
      const pt = { x, y };

      if (isPointInWater(pt, this.map, 34)) continue;

      let closest = Infinity;
      for (const st of this.stations) {
        const d = distance(pt, st);
        if (d < closest) closest = d;
      }
      if (closest < minDist) continue;

      // 优先选择间距舒适（110~240）且不扎堆的位置
      let score = -Math.abs(closest - 165);
      if (preferCrossWater && firstStation) {
        const crosses = countEdgeWaterCrossings(firstStation, pt, this.map);
        if (crosses >= 1) score += 120;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = pt;
      }
    }

    if (!bestCandidate) return null;
    const shape = this._pickNextStationShape();
    const st = this._createStation(shape, bestCandidate.x, bestCandidate.y, false);
    this._invalidateNetwork();
    return st;
  }

  _addPassengerToStation(station, targetShape) {
    const p = {
      id: this._nextPassengerId++,
      targetShape,
      originStationId: station.id,
      spawnTime: this.elapsedTime,
      justTransferredFromLine: null,
    };
    station.passengers.push(p);
    this._emit('passenger_spawned', { stationId: station.id, targetShape });
    return p;
  }

  _spawnRandomPassenger() {
    if (this.stations.length < 2) return null;

    // 新手宽容保护：玩家尚未修建任何线路且开局前 20 秒内，不让站点溢出致死
    const hasAnyActiveLine = this.lines.some((l) => l.stationIds.length >= 2);
    const eligibleStations = this.stations.filter((s) => {
      if (!hasAnyActiveLine && this.totalConnectionsEver === 0 && this.elapsedTime < 20 && s.passengers.length >= 4) {
        return false;
      }
      return s.passengers.length < s.capacity + 6;
    });
    if (eligibleStations.length === 0) return null;

    const station = this.rng.pick(eligibleStations);
    const availableShapes = [...new Set(this.stations.map((s) => s.shape))].filter(
      (sh) => sh !== station.shape
    );
    if (availableShapes.length === 0) return null;

    // 稀有形状略微增加跨区出行需求权重，鼓励玩家搭建换乘网
    const weighted = availableShapes.map((sh) => {
      const spec = SHAPE_MAP[sh];
      const countOfShape = this.stations.filter((s) => s.shape === sh).length;
      const w = spec && spec.rarity === 'rare' ? 1.55 : countOfShape === 1 ? 1.35 : 1.0;
      return { sh, w };
    });
    const sumW = weighted.reduce((acc, item) => acc + item.w, 0);
    let r = this.rng.next() * sumW;
    let chosen = weighted[0].sh;
    for (const item of weighted) {
      r -= item.w;
      if (r <= 0) {
        chosen = item.sh;
        break;
      }
    }

    return this._addPassengerToStation(station, chosen);
  }

  // ==========================================================================
  // 线路几何、桥梁校验、连线 / 成环 / 插入 / 撤销 / 清空
  // ==========================================================================

  buildStarterLine() {
    if (this.phase !== 'playing' || this.mode !== 'classic' || this.totalConnectionsEver || this.stations.length !== 3) return false;
    // Check all three possible middle stops before committing any resources.
    const [a, b, c] = this.stations.map(station => station.id);
    const routes = [[a, b, c], [a, c, b], [b, a, c]].map(ids => {
      const { tunnelsUsed, segments } = this._buildSegmentsForSequence(ids, false);
      return { ids, tunnelsUsed, length: segments[0].length + segments[1].length };
    });
    routes.sort((x, y) => x.tunnelsUsed - y.tunnelsUsed || x.length - y.length);
    const { ids, tunnelsUsed } = routes[0];
    if (tunnelsUsed > this.availableTunnels) return false;
    return this.connectStations(0, ids[0], ids[1]).ok && this.connectStations(0, ids[1], ids[2]).ok;
  }

  _buildSegmentsForSequence(stationIds, isLoop) {
    const segments = [];
    if (stationIds.length < 2) return { segments, tunnelsUsed: 0 };

    const edgeCount = isLoop ? stationIds.length : stationIds.length - 1;
    let tunnelsUsed = 0;

    for (let i = 0; i < edgeCount; i += 1) {
      const fromId = stationIds[i];
      const toId = stationIds[(i + 1) % stationIds.length];
      const a = this.getStation(fromId);
      const b = this.getStation(toId);
      if (!a || !b) continue;
      const points = computeOctilinearPoints(a, b, this.map);
      const { total } = measurePolyline(points);
      const crossings = getPolylineWaterCrossings(points, this.map);
      tunnelsUsed += crossings.length;
      segments.push({
        fromId,
        toId,
        points,
        length: Math.max(1, total),
        crossings,
        tunnels: crossings.length,
      });
    }

    return { segments, tunnelsUsed };
  }

  /**
   * 预览从 fromId 连线到 toId 的结果（用于渲染拖拽预览与桥梁提示）
   */
  previewConnection(lineId, fromId, toId) {
    const line = this.getLine(lineId);
    const a = this.getStation(fromId);
    const b = this.getStation(toId);
    if (!line || !line.unlocked || !a || !b || fromId === toId) {
      return { valid: false, reason: 'invalid' };
    }

    const plan = this._planConnection(line, fromId, toId);
    if (!plan.valid) return plan;

    const built = this._buildSegmentsForSequence(plan.nextStationIds, plan.nextIsLoop);
    const tunnelDelta = built.tunnelsUsed - line.tunnelsUsed;
    const canAfford = tunnelDelta <= this.availableTunnels;
    const edgePoints = computeOctilinearPoints(a, b, this.map);
    const edgeCrossings = getPolylineWaterCrossings(edgePoints, this.map);

    return {
      valid: canAfford,
      canAfford,
      reason: canAfford ? 'ok' : 'no_tunnels',
      action: plan.action,
      tunnelDelta,
      edgeTunnels: edgeCrossings.length,
      availableTunnels: this.availableTunnels,
      points: edgePoints,
      crossings: edgeCrossings,
      willBeLoop: plan.nextIsLoop,
    };
  }

  _planConnection(line, fromId, toId) {
    const ids = line.stationIds;
    const len = ids.length;

    // 1. 空线路新建
    if (len === 0) {
      return {
        valid: true,
        action: 'create',
        nextStationIds: [fromId, toId],
        nextIsLoop: false,
        trainIndexShift: 0,
      };
    }

    const fromIdx = ids.indexOf(fromId);
    const toIdx = ids.indexOf(toId);

    // 2. 反向拖回最后一个区间 -> 撤回末端 / 断开环线
    if (line.isLoop) {
      if ((fromIdx === len - 1 && toIdx === 0) || (fromIdx === 0 && toIdx === len - 1)) {
        return {
          valid: true,
          action: 'open_loop',
          nextStationIds: [...ids],
          nextIsLoop: false,
          trainIndexShift: 0,
        };
      }
    } else if (len >= 2) {
      if (fromIdx === len - 1 && toIdx === len - 2) {
        const nextIds = ids.slice(0, -1);
        return {
          valid: true,
          action: nextIds.length < 2 ? 'clear' : 'retract_tail',
          nextStationIds: nextIds.length < 2 ? [] : nextIds,
          nextIsLoop: false,
          trainIndexShift: 0,
        };
      }
      if (fromIdx === 0 && toIdx === 1) {
        const nextIds = ids.slice(1);
        return {
          valid: true,
          action: nextIds.length < 2 ? 'clear' : 'retract_head',
          nextStationIds: nextIds.length < 2 ? [] : nextIds,
          nextIsLoop: false,
          trainIndexShift: -1,
        };
      }
    }

    // 3. 闭合成环线（首尾相连，至少 3 座站）
    if (!line.isLoop && len >= 3) {
      if ((fromIdx === len - 1 && toIdx === 0) || (fromIdx === 0 && toIdx === len - 1)) {
        return {
          valid: true,
          action: 'loop',
          nextStationIds: [...ids],
          nextIsLoop: true,
          trainIndexShift: 0,
        };
      }
    }

    // 4. 从尾端延伸到新站
    if (!line.isLoop && fromIdx === len - 1 && toIdx === -1) {
      return {
        valid: true,
        action: 'extend_tail',
        nextStationIds: [...ids, toId],
        nextIsLoop: false,
        trainIndexShift: 0,
      };
    }

    // 5. 从首端延伸到新站
    if (!line.isLoop && fromIdx === 0 && toIdx === -1) {
      return {
        valid: true,
        action: 'extend_head',
        nextStationIds: [toId, ...ids],
        nextIsLoop: false,
        trainIndexShift: 1,
      };
    }

    // 6. 反向选择（玩家先点了新站，再点线路首/尾端）
    if (!line.isLoop && fromIdx === -1 && toIdx === len - 1) {
      return {
        valid: true,
        action: 'extend_tail',
        nextStationIds: [...ids, fromId],
        nextIsLoop: false,
        trainIndexShift: 0,
      };
    }
    if (!line.isLoop && fromIdx === -1 && toIdx === 0) {
      return {
        valid: true,
        action: 'extend_head',
        nextStationIds: [fromId, ...ids],
        nextIsLoop: false,
        trainIndexShift: 1,
      };
    }

    // 7. 从线路中间站点（或环线上任意站）顺手插入一座未在线上的新站
    if (fromIdx !== -1 && toIdx === -1) {
      const insertResult = this._chooseBestInsertion(ids, line.isLoop, fromIdx, toId);
      return {
        valid: true,
        action: 'insert',
        nextStationIds: insertResult.nextIds,
        nextIsLoop: line.isLoop,
        insertPos: insertResult.insertPos,
        trainIndexShift: 0,
      };
    }
    if (fromIdx === -1 && toIdx !== -1) {
      const insertResult = this._chooseBestInsertion(ids, line.isLoop, toIdx, fromId);
      return {
        valid: true,
        action: 'insert',
        nextStationIds: insertResult.nextIds,
        nextIsLoop: line.isLoop,
        insertPos: insertResult.insertPos,
        trainIndexShift: 0,
      };
    }

    return { valid: false, reason: 'already_connected' };
  }

  _chooseBestInsertion(ids, isLoop, anchorIdx, newStationId) {
    const len = ids.length;
    const candidates = [];

    // 候选 A：插在 anchorIdx 之后
    const afterIds = [...ids];
    afterIds.splice(anchorIdx + 1, 0, newStationId);
    candidates.push({ nextIds: afterIds, insertPos: anchorIdx + 1 });

    // 候选 B：插在 anchorIdx 之前
    if (anchorIdx > 0 || isLoop) {
      const beforeIds = [...ids];
      beforeIds.splice(anchorIdx, 0, newStationId);
      candidates.push({ nextIds: beforeIds, insertPos: anchorIdx });
    }

    let best = candidates[0];
    let bestCost = Infinity;
    for (const c of candidates) {
      const built = this._buildSegmentsForSequence(c.nextIds, isLoop);
      const totalLen = built.segments.reduce((acc, s) => acc + s.length, 0);
      const cost = built.tunnelsUsed * 1000 + totalLen;
      if (cost < bestCost) {
        bestCost = cost;
        best = c;
      }
    }
    return best;
  }

  /**
   * 连接两座站点（支持新建、首尾延伸、闭合成环、中途插站、回拖撤回）
   */
  connectStations(lineId, fromId, toId) {
    const line = this.getLine(lineId);
    if (!line) return { ok: false, reason: 'invalid_line' };
    if (!line.unlocked) return { ok: false, reason: 'line_locked' };
    if (fromId === toId) return { ok: false, reason: 'same_station' };
    if (!this.getStation(fromId) || !this.getStation(toId)) {
      return { ok: false, reason: 'invalid_station' };
    }

    const plan = this._planConnection(line, fromId, toId);
    if (!plan.valid) {
      return { ok: false, reason: plan.reason };
    }

    if (plan.action === 'clear') {
      this.clearLine(lineId);
      return { ok: true, action: 'clear', lineId };
    }

    const built = this._buildSegmentsForSequence(plan.nextStationIds, plan.nextIsLoop);
    const tunnelDelta = built.tunnelsUsed - line.tunnelsUsed;

    if (tunnelDelta > this.availableTunnels) {
      this._emit('error_no_tunnels', {
        lineId,
        fromId,
        toId,
        needed: tunnelDelta,
        available: this.availableTunnels,
      });
      return {
        ok: false,
        reason: 'no_tunnels',
        needed: tunnelDelta,
        available: this.availableTunnels,
      };
    }

    const wasEmpty = line.stationIds.length === 0;
    line.stationIds = plan.nextStationIds;
    line.isLoop = plan.nextIsLoop;
    line.segments = built.segments;
    line.tunnelsUsed = built.tunnelsUsed;

    // 同步调整已运行列车的区间索引，避免跳变
    const maxSegIdx = Math.max(0, line.segments.length - 1);
    for (const train of line.trains) {
      if (plan.action === 'extend_head') {
        train.segmentIndex += 1;
      } else if (plan.action === 'retract_head') {
        train.segmentIndex = Math.max(0, train.segmentIndex - 1);
      } else if (plan.action === 'insert' && typeof plan.insertPos === 'number') {
        if (train.segmentIndex >= plan.insertPos) {
          train.segmentIndex += 1;
        }
      }
      if (train.segmentIndex > maxSegIdx) {
        train.segmentIndex = maxSegIdx;
        train.t = Math.min(train.t, 0.99);
        train.direction = -1;
      }
      this._updateTrainPose(line, train);
    }

    // 新建空线路时自动配发一列待命列车（优先高速快车，否则普通列车）
    if (wasEmpty && line.trains.length === 0) {
      this._autoDeployTrainToLine(line);
    }

    if (plan.action !== 'retract_tail' && plan.action !== 'retract_head' && plan.action !== 'open_loop') {
      this.totalConnectionsEver += 1;
    }

    this.activeLineId = line.id;
    this.activeHint = null;
    this._invalidateNetwork();

    this._emit('line_connected', {
      lineId: line.id,
      fromId,
      toId,
      action: plan.action,
      isLoop: line.isLoop,
      tunnelsAdded: tunnelDelta,
    });

    if (plan.action === 'loop') {
      this._emit('loop_created', { lineId: line.id });
    }

    return {
      ok: true,
      action: plan.action,
      lineId: line.id,
      isLoop: line.isLoop,
      tunnelsAdded: tunnelDelta,
    };
  }

  /**
   * 显式将站点插入指定线路的 afterIndex 之后
   */
  insertStationOnLine(lineId, afterIndex, stationId) {
    const line = this.getLine(lineId);
    if (!line || !line.unlocked || line.stationIds.length < 2) {
      return { ok: false, reason: 'invalid_line' };
    }
    if (!this.getStation(stationId) || line.stationIds.includes(stationId)) {
      return { ok: false, reason: 'invalid_station' };
    }
    const pos = Math.max(0, Math.min(line.stationIds.length, afterIndex + 1));
    const nextIds = [...line.stationIds];
    nextIds.splice(pos, 0, stationId);

    const built = this._buildSegmentsForSequence(nextIds, line.isLoop);
    const tunnelDelta = built.tunnelsUsed - line.tunnelsUsed;
    if (tunnelDelta > this.availableTunnels) {
      this._emit('error_no_tunnels', {
        lineId,
        fromId: line.stationIds[Math.max(0, pos - 1)],
        toId: stationId,
        needed: tunnelDelta,
        available: this.availableTunnels,
      });
      return { ok: false, reason: 'no_tunnels', needed: tunnelDelta, available: this.availableTunnels };
    }

    line.stationIds = nextIds;
    line.segments = built.segments;
    line.tunnelsUsed = built.tunnelsUsed;
    for (const train of line.trains) {
      if (train.segmentIndex >= pos) train.segmentIndex += 1;
      this._updateTrainPose(line, train);
    }

    this.totalConnectionsEver += 1;
    this.activeHint = null;
    this._invalidateNetwork();
    this._emit('line_modified', { lineId, action: 'insert', stationId });
    return { ok: true, action: 'insert', lineId, tunnelsAdded: tunnelDelta };
  }

  /**
   * 移除线路末尾站（若为环线则先断开环线；若不足 2 站则整条清空并归还列车与桥梁）
   */
  removeLastStation(lineId) {
    const line = this.getLine(lineId);
    if (!line || line.stationIds.length === 0) {
      return { ok: false, reason: 'empty_line' };
    }

    if (line.isLoop) {
      line.isLoop = false;
      const built = this._buildSegmentsForSequence(line.stationIds, false);
      const refunded = line.tunnelsUsed - built.tunnelsUsed;
      line.segments = built.segments;
      line.tunnelsUsed = built.tunnelsUsed;
      for (const train of line.trains) {
        if (train.segmentIndex >= line.segments.length) {
          train.segmentIndex = Math.max(0, line.segments.length - 1);
          train.t = 0.95;
          train.direction = -1;
        }
        this._updateTrainPose(line, train);
      }
      this._invalidateNetwork();
      this._emit('line_modified', { lineId, action: 'open_loop', refundedTunnels: refunded });
      return { ok: true, action: 'open_loop', refundedTunnels: refunded };
    }

    if (line.stationIds.length <= 2) {
      return this.clearLine(lineId);
    }

    const removedId = line.stationIds.pop();
    const built = this._buildSegmentsForSequence(line.stationIds, false);
    const refunded = line.tunnelsUsed - built.tunnelsUsed;
    line.segments = built.segments;
    line.tunnelsUsed = built.tunnelsUsed;

    const maxSegIdx = Math.max(0, line.segments.length - 1);
    for (const train of line.trains) {
      if (train.segmentIndex > maxSegIdx) {
        train.segmentIndex = maxSegIdx;
        train.t = 0.95;
        train.direction = -1;
      }
      this._updateTrainPose(line, train);
    }

    this._invalidateNetwork();
    this._emit('line_modified', { lineId, action: 'retract_tail', removedId, refundedTunnels: refunded });
    return { ok: true, action: 'retract_tail', removedId, refundedTunnels: refunded };
  }

  /**
   * 清空整条线路，全额退还桥梁与列车/车厢资产，车上乘客妥善就近下车
   */
  clearLine(lineId) {
    const line = this.getLine(lineId);
    if (!line) return { ok: false, reason: 'invalid_line' };
    if (line.stationIds.length === 0 && line.trains.length === 0) {
      return { ok: false, reason: 'already_empty' };
    }

    const refundedTunnels = line.tunnelsUsed;

    // 车上乘客就近回到本线最邻近车站（不丢失也不白得分）
    for (const train of line.trains) {
      if (train.passengers.length > 0 && line.stationIds.length > 0) {
        let nearest = this.getStation(line.stationIds[0]);
        let bestD = Infinity;
        for (const sid of line.stationIds) {
          const st = this.getStation(sid);
          if (!st) continue;
          const d = distance(train, st);
          if (d < bestD) {
            bestD = d;
            nearest = st;
          }
        }
        if (nearest) {
          for (const p of train.passengers) {
            if (p.targetShape !== nearest.shape) {
              p.justTransferredFromLine = null;
              nearest.passengers.push(p);
            }
          }
        }
      }
    }

    line.stationIds = [];
    line.isLoop = false;
    line.segments = [];
    line.tunnelsUsed = 0;
    line.trains = [];

    this._invalidateNetwork();
    this._emit('line_cleared', { lineId, refundedTunnels });
    return { ok: true, lineId, refundedTunnels };
  }

  // ==========================================================================
  // 列车与车厢部署
  // ==========================================================================

  _createTrainOnLine(line, { isExpress = false, carriages = 0 } = {}) {
    const existingCount = line.trains.length;
    const segCount = Math.max(1, line.segments.length);
    const segmentIndex = existingCount % segCount;
    // 第二列起交错方向发车，环线形成双向上下行，直线形成对向穿梭
    const direction = existingCount % 2 === 0 ? 1 : -1;
    const t = existingCount === 0 ? 0.05 : direction === 1 ? 0.25 : 0.75;

    const train = {
      id: this._nextTrainId++,
      lineId: line.id,
      isExpress: Boolean(isExpress),
      carriages,
      segmentIndex,
      t,
      direction,
      dwellTimer: 0,
      passengers: [],
      x: 0,
      y: 0,
      angle: 0,
      trail: [],
    };
    this._updateTrainPose(line, train);
    line.trains.push(train);
    return train;
  }

  _autoDeployTrainToLine(line) {
    if (line.segments.length === 0) return null;
    let train = null;
    if (this.availableExpressTrains > 0) {
      train = this._createTrainOnLine(line, { isExpress: true, carriages: 0 });
    } else if (this.availableRegularTrains > 0) {
      train = this._createTrainOnLine(line, { isExpress: false, carriages: 0 });
    }
    if (train && this.availableCarriages > 0) {
      const attach = Math.min(this.availableCarriages, MAX_CARRIAGES_PER_TRAIN - train.carriages);
      train.carriages += attach;
    }
    if (train) {
      this._invalidateNetwork();
    }
    return train;
  }

  /**
   * 手动向指定已开通线路增派一列待命列车
   */
  assignTrainToLine(lineId, preferExpress = true) {
    const line = this.getLine(lineId);
    if (!line || !line.unlocked || line.segments.length === 0) {
      return { ok: false, reason: 'line_inactive' };
    }
    if (this.availableTrains <= 0) {
      return { ok: false, reason: 'no_trains' };
    }

    const useExpress = preferExpress
      ? this.availableExpressTrains > 0
      : this.availableRegularTrains <= 0 && this.availableExpressTrains > 0;

    const train = this._createTrainOnLine(line, { isExpress: useExpress, carriages: 0 });
    this._invalidateNetwork();
    this._emit('train_deployed', { lineId, trainId: train.id, isExpress: train.isExpress });
    return { ok: true, trainId: train.id, isExpress: train.isExpress, lineId };
  }

  /**
   * 为指定线路上最需要扩容的列车加挂一节扩容车厢（+6 座）
   */
  attachCarriageToLine(lineId) {
    const line = this.getLine(lineId);
    if (!line || !line.unlocked || line.trains.length === 0) {
      return { ok: false, reason: 'line_inactive' };
    }
    if (this.availableCarriages <= 0) {
      return { ok: false, reason: 'no_carriages' };
    }

    const target = [...line.trains]
      .filter((t) => t.carriages < MAX_CARRIAGES_PER_TRAIN)
      .sort((a, b) => a.carriages - b.carriages)[0];
    if (!target) {
      return { ok: false, reason: 'trains_full' };
    }

    target.carriages += 1;
    this._emit('carriage_attached', { lineId, trainId: target.id, carriages: target.carriages });
    return { ok: true, lineId, trainId: target.id, capacity: getTrainCapacity(target) };
  }

  // ==========================================================================
  // 多线换乘最短路路由（反向多源 Dijkstra，随拓扑变更自动缓存）
  // ==========================================================================

  _invalidateNetwork() {
    this._networkVersion += 1;
  }

  _ensureRoutingCache() {
    if (this._routingCacheVersion === this._networkVersion && this._routingCache) {
      return this._routingCache;
    }

    this._routingCache = buildRoutingCache(this.lines, this.stations);
    this._routingCacheVersion = this._networkVersion;
    return this._routingCache;
  }

  /**
   * 查询从某站点出发是否能经由当前轨道网（含多线换乘）抵达目标形状
   */
  getShortestCostToShape(stationId, targetShape) {
    const cache = this._ensureRoutingCache();
    const map = cache.distPlatform[targetShape];
    if (!map) return Infinity;
    const cost = map.get(stationId);
    return cost === undefined ? Infinity : cost;
  }

  // ==========================================================================
  // 主模拟步进 tick(dt)
  // ==========================================================================

  tick(rawDt) {
    if (this.phase !== 'playing') return;
    const clampedDt = Math.max(0, Math.min(0.1, rawDt));

    // 即使在暂停状态，也允许柔和刷新站点出现动画与视觉波纹
    for (const st of this.stations) {
      st.spawnAge = Math.min(1, st.spawnAge + clampedDt * 2.6);
      if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - clampedDt * 1.4);
    }
    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const fx = this.effects[i];
      fx.age += clampedDt;
      if (fx.age >= fx.duration) {
        this.effects.splice(i, 1);
      }
    }

    if (this.paused) return;

    const dt = clampedDt * this.speed;
    this.elapsedTime += dt;

    // 1. 更新日历与周里程碑（每 7 游戏日 ~28s@1× 触发一次三选一扩容）
    const totalDays = this.elapsedTime / SECONDS_PER_DAY;
    const newDay = Math.floor(totalDays) + 1;
    this.dayProgress = totalDays - Math.floor(totalDays);
    if (newDay > this.day) {
      this.day = newDay;
      const completedWeek = Math.floor((this.day - 1) / DAYS_PER_WEEK);
      if (completedWeek >= this.week) {
        this._triggerWeeklyDraft();
        return;
      }
    }

    // 2. 站点有机生长
    this._stationSpawnTimer -= dt;
    if (this._stationSpawnTimer <= 0) {
      this._spawnNewStation();
      const baseInterval = Math.min(19.5, 11.2 + this.stations.length * 0.42);
      this._stationSpawnTimer = baseInterval * this.map.stationIntervalMultiplier;
    }

    // 3. 乘客生成（随天数平滑递增）
    this._passengerSpawnTimer -= dt;
    if (this._passengerSpawnTimer <= 0) {
      this._spawnRandomPassenger();
      const difficultyRamp = 1 + (this.day - 1) * 0.085;
      const interval = Math.max(0.68, (2.55 / difficultyRamp) / this.map.spawnRateMultiplier);
      this._passengerSpawnTimer = interval * this.rng.range(0.82, 1.18);
    }

    // 4. 列车移动与站点上下客
    for (const line of this.lines) {
      if (line.segments.length === 0) continue;
      for (const train of line.trains) {
        this._updateTrain(line, train, dt);
      }
    }

    // 5. 站点拥挤倒计时与险情挽救判定
    for (const st of this.stations) {
      if (st.passengers.length > st.capacity) {
        st.overcrowdTimer += dt;
        st.overcrowdRatio = Math.min(1, st.overcrowdTimer / OVERCROWD_LIMIT);
        if (st.overcrowdRatio >= 0.55) {
          st.wasCritical = true;
        }
        if (st.overcrowdRatio >= 0.6) {
          const lastWarn = this._overcrowdWarnCooldown.get(st.id) || -99;
          const warnGap = st.overcrowdRatio >= 0.8 ? 0.85 : 1.5;
          if (this.elapsedTime - lastWarn >= warnGap) {
            this._overcrowdWarnCooldown.set(st.id, this.elapsedTime);
            this._emit('overcrowd_warning', { stationId: st.id, ratio: st.overcrowdRatio });
          }
        }
        if (st.overcrowdTimer >= OVERCROWD_LIMIT) {
          this._triggerGameOver(st);
          return;
        }
      } else {
        if (st.wasCritical && st.overcrowdRatio >= 0.55) {
          this.clutchSaves += 1;
          this._emit('clutch_save', {
            stationId: st.id,
            x: st.x,
            y: st.y,
            savedAtRatio: st.overcrowdRatio,
          });
          this._addEffect('clutch', st.x, st.y, { color: '#2dd4bf', radius: 58, duration: 1.05, text: '险情解除!' });
        }
        st.wasCritical = false;
        st.overcrowdTimer = Math.max(0, st.overcrowdTimer - dt * 3.5);
        st.overcrowdRatio = st.overcrowdTimer / OVERCROWD_LIMIT;
      }
    }

    // 6. 峰值运力统计（人 / 分钟）
    if (this.elapsedTime >= 6) {
      const rate = Math.round((this.score / this.elapsedTime) * 60);
      if (rate > this.peakPassengersPerMinute) {
        this.peakPassengersPerMinute = rate;
      }
    }
  }

  _updateTrainPose(line, train) {
    const seg = line.segments[train.segmentIndex];
    if (!seg) return;
    const pose = samplePolyline(seg.points, train.t);
    train.x = pose.x;
    train.y = pose.y;
    train.angle = train.direction >= 0 ? pose.angle : pose.angle + Math.PI;
  }

  _updateTrain(line, train, dt) {
    if (line.segments.length === 0) return;

    if (train.dwellTimer > 0) {
      train.dwellTimer = Math.max(0, train.dwellTimer - dt);
      return;
    }

    const seg = line.segments[train.segmentIndex];
    if (!seg) {
      train.segmentIndex = 0;
      train.t = 0;
      return;
    }

    const speed = BASE_TRAIN_SPEED * (train.isExpress ? EXPRESS_SPEED_MULTIPLIER : 1);
    const deltaT = (speed * dt) / Math.max(1, seg.length);
    train.t += deltaT * train.direction;

    let arrivedStationId = null;
    let arrivedStationIndex = -1;

    if (train.direction > 0 && train.t >= 1) {
      arrivedStationId = seg.toId;
      if (line.isLoop) {
        train.segmentIndex = (train.segmentIndex + 1) % line.segments.length;
        train.t = 0;
        arrivedStationIndex = train.segmentIndex;
      } else if (train.segmentIndex < line.segments.length - 1) {
        train.segmentIndex += 1;
        train.t = 0;
        arrivedStationIndex = train.segmentIndex;
      } else {
        // 到达非环线尾端：掉头折返
        train.t = 1;
        train.direction = -1;
        arrivedStationIndex = line.stationIds.length - 1;
      }
    } else if (train.direction < 0 && train.t <= 0) {
      arrivedStationId = seg.fromId;
      if (line.isLoop) {
        train.segmentIndex = (train.segmentIndex - 1 + line.segments.length) % line.segments.length;
        train.t = 1;
        arrivedStationIndex = (train.segmentIndex + 1) % line.stationIds.length;
      } else if (train.segmentIndex > 0) {
        train.segmentIndex -= 1;
        train.t = 1;
        arrivedStationIndex = train.segmentIndex + 1;
      } else {
        // 到达非环线首端：掉头折返
        train.t = 0;
        train.direction = 1;
        arrivedStationIndex = 0;
      }
    }

    this._updateTrainPose(line, train);

    // 记录快车光尾迹（轻量固定长度）
    if (train.isExpress) {
      train.trail.push({ x: train.x, y: train.y });
      if (train.trail.length > 9) train.trail.shift();
    } else if (train.trail.length > 0) {
      train.trail.length = 0;
    }

    if (arrivedStationId !== null) {
      const station = this.getStation(arrivedStationId);
      if (station) {
        this._handleStationArrival(line, train, station, arrivedStationIndex);
      }
    }
  }

  _getNextStopStationId(line, train, currentStationIndex) {
    const n = line.stationIds.length;
    if (n < 2) return null;
    if (line.isLoop) {
      const idx = currentStationIndex >= 0 ? currentStationIndex : 0;
      const nextIdx = train.direction > 0 ? (idx + 1) % n : (idx - 1 + n) % n;
      return line.stationIds[nextIdx];
    }
    const idx = currentStationIndex >= 0 ? currentStationIndex : 0;
    if (train.direction > 0) {
      return idx < n - 1 ? line.stationIds[idx + 1] : line.stationIds[idx - 1];
    }
    return idx > 0 ? line.stationIds[idx - 1] : line.stationIds[idx + 1];
  }

  _handleStationArrival(line, train, station, stationIndex) {
    const cache = this._ensureRoutingCache();
    const nextStopId = this._getNextStopStationId(line, train, stationIndex);
    let movedCount = 0;
    let deliveredHere = 0;
    const justAlightedIds = new Set();

    // 1. 先下后上：处理抵达目的地 & 换乘下车
    for (let i = train.passengers.length - 1; i >= 0; i -= 1) {
      const p = train.passengers[i];
      if (station.shape === p.targetShape) {
        train.passengers.splice(i, 1);
        this.score += 1;
        this.weeklyDelivered += 1;
        movedCount += 1;
        deliveredHere += 1;
        this._emit('passenger_delivered', {
          lineId: line.id,
          trainId: train.id,
          stationId: station.id,
          shape: station.shape,
          x: station.x,
          y: station.y,
          score: this.score,
          combo: deliveredHere,
        });
        this._addEffect('score', station.x + (deliveredHere - 1) * 10, station.y - 18, {
          text: '+1',
          color: line.color,
          duration: 0.9,
        });
        continue;
      }

      // 判定是否需要在此站换乘其他线路
      const otherLines = (cache.stationLineMap.get(station.id) || []).filter((lid) => lid !== line.id);
      if (otherLines.length > 0) {
        const onLineForShape = cache.distOnLine[p.targetShape];
        if (onLineForShape) {
          let bestOtherCost = Infinity;
          const stLineCosts = onLineForShape.get(station.id);
          if (stLineCosts) {
            for (const otherLid of otherLines) {
              const c = stLineCosts.get(otherLid);
              if (c !== undefined && c + 0.5 < bestOtherCost) {
                bestOtherCost = c + 0.5;
              }
            }
          }

          let stayCost = Infinity;
          if (nextStopId !== null) {
            const nextCosts = onLineForShape.get(nextStopId);
            const cNext = nextCosts ? nextCosts.get(line.id) : undefined;
            if (cNext !== undefined) stayCost = 1 + cNext;
          }

          // 若换乘其他线路显著更短（或本线根本到不了目标形状），在此下车换乘
          if (bestOtherCost + 0.25 < stayCost) {
            train.passengers.splice(i, 1);
            p.justTransferredFromLine = line.id;
            station.passengers.push(p);
            justAlightedIds.add(p.id);
            movedCount += 1;
            this._emit('passenger_transferred', {
              lineId: line.id,
              trainId: train.id,
              stationId: station.id,
              targetShape: p.targetShape,
            });
          }
        }
      }
    }

    // 2. 站台候车乘客智能上车（按多线最短路 + 列车实际行驶方向筛选）
    const capacity = getTrainCapacity(train);
    if (train.passengers.length < capacity && nextStopId !== null) {
      for (let i = 0; i < station.passengers.length && train.passengers.length < capacity; ) {
        const p = station.passengers[i];
        if (justAlightedIds.has(p.id)) {
          i += 1;
          continue;
        }
        if (this._shouldPassengerBoard(p, station.id, line.id, nextStopId, cache)) {
          station.passengers.splice(i, 1);
          p.justTransferredFromLine = null;
          train.passengers.push(p);
          movedCount += 1;
          this._emit('passenger_boarded', {
            lineId: line.id,
            trainId: train.id,
            stationId: station.id,
            targetShape: p.targetShape,
          });
        } else {
          i += 1;
        }
      }
    }

    // 3. 若刚靠本趟车瞬间缓解严重拥挤，立刻触发险情解除反馈
    if (station.wasCritical && station.overcrowdRatio >= 0.55 && station.passengers.length <= station.capacity) {
      this.clutchSaves += 1;
      const savedAtRatio = station.overcrowdRatio;
      station.wasCritical = false;
      station.overcrowdTimer = Math.max(0, station.overcrowdTimer - 4);
      station.overcrowdRatio = station.overcrowdTimer / OVERCROWD_LIMIT;
      this._emit('clutch_save', {
        stationId: station.id,
        x: station.x,
        y: station.y,
        savedAtRatio,
      });
      this._addEffect('clutch', station.x, station.y, { color: '#2dd4bf', radius: 58, duration: 1.05, text: '险情解除!' });
    }

    // 4. 黄金枢纽站双倍上下客速度（停站时间减半）
    if (movedCount > 0) {
      const rateFactor = station.isInterchange ? 0.5 : 1.0;
      train.dwellTimer = (0.18 + movedCount * 0.065) * rateFactor;
    } else {
      train.dwellTimer = 0.04;
    }
  }

  _shouldPassengerBoard(passenger, stationId, lineId, nextStopId, cache) {
    const platMap = cache.distPlatform[passenger.targetShape];
    const onLineMap = cache.distOnLine[passenger.targetShape];
    if (!platMap || !onLineMap) return false;

    const platformDist = platMap.get(stationId);
    if (platformDist === undefined || !Number.isFinite(platformDist)) return false;

    const nextCosts = onLineMap.get(nextStopId);
    const nextDist = nextCosts ? nextCosts.get(lineId) : undefined;
    if (nextDist === undefined || !Number.isFinite(nextDist)) return false;

    // 刚从该线换乘下来的乘客，除非没有其他线路更优，否则不原地复上同线
    if (passenger.justTransferredFromLine === lineId) {
      const otherLines = (cache.stationLineMap.get(stationId) || []).filter((lid) => lid !== lineId);
      const hasBetterOther = otherLines.some((otherLid) => {
        const c = onLineMap.get(stationId)?.get(otherLid);
        return c !== undefined && c + 0.5 <= 1 + nextDist + 0.25;
      });
      if (hasBetterOther) return false;
    }

    // 上车向 nextStopId 推进后，总成本不超过从本站出发的最优方案 + 0.5，且确有进展
    const rideCost = 1 + nextDist;
    return rideCost <= platformDist + 0.5 && nextDist < platformDist;
  }

  // ==========================================================================
  // 每周里程碑三选一（新线路 / 高速快车 / 加挂车厢 / 枢纽扩建 / 桥梁）
  // ==========================================================================

  _pickBusiestLine(requireTrains = false) {
    const candidates = this.lines.filter((l) => {
      if (!l.unlocked || l.segments.length === 0) return false;
      if (requireTrains && l.trains.length === 0) return false;
      return true;
    });
    if (candidates.length === 0) return null;

    let best = candidates[0];
    let bestLoad = -1;
    for (const line of candidates) {
      let waiting = 0;
      for (const sid of line.stationIds) {
        const st = this.getStation(sid);
        if (st) waiting += st.passengers.length + st.overcrowdRatio * 8;
      }
      const onboard = line.trains.reduce((acc, t) => acc + t.passengers.length, 0);
      const load = (waiting + onboard + line.stationIds.length * 1.2) / Math.max(1, line.trains.length);
      if (load > bestLoad) {
        bestLoad = load;
        best = line;
      }
    }
    return best;
  }

  _pickBusiestUpgradeableStation() {
    const candidates = this.stations.filter((s) => !s.isInterchange);
    if (candidates.length === 0) return null;

    const cache = this._ensureRoutingCache();
    return [...candidates].sort((a, b) => {
      if (b.overcrowdRatio !== a.overcrowdRatio) return b.overcrowdRatio - a.overcrowdRatio;
      if (b.passengers.length !== a.passengers.length) return b.passengers.length - a.passengers.length;
      const linesA = (cache.stationLineMap.get(a.id) || []).length;
      const linesB = (cache.stationLineMap.get(b.id) || []).length;
      if (linesB !== linesA) return linesB - linesA;
      return a.id - b.id;
    })[0];
  }

  _buildWeeklyChoices() {
    const pool = WEEKLY_UPGRADES.filter((u) => {
      if (u.id === 'new_line' && this.unlockedLineCount >= LINE_PALETTE.length) return false;
      if (u.id === 'interchange' && !this._pickBusiestUpgradeableStation()) return false;
      return true;
    });

    const selected = [];
    const remaining = [...pool];

    // 第一周高概率提供新线路或快车，帮助玩家快速拓展路网
    if (this.week === 1) {
      const nlIdx = remaining.findIndex((u) => u.id === 'new_line');
      if (nlIdx !== -1) {
        selected.push(remaining.splice(nlIdx, 1)[0]);
      }
    }

    // 桥梁告急时优先纳入桥梁选项
    if (this.availableTunnels <= 1 && selected.length < 3) {
      const tunIdx = remaining.findIndex((u) => u.id === 'tunnels');
      if (tunIdx !== -1 && this.rng.next() < 0.75) {
        selected.push(remaining.splice(tunIdx, 1)[0]);
      }
    }

    const shuffled = this.rng.shuffle(remaining);
    while (selected.length < 3 && shuffled.length > 0) {
      selected.push(shuffled.shift());
    }

    // 附加实时生效目标预览文案
    const busyLine = this._pickBusiestLine(false);
    const busyTrainLine = this._pickBusiestLine(true);
    const busyStation = this._pickBusiestUpgradeableStation();

    return selected.map((u) => {
      let targetPreview = '';
      if (u.id === 'new_line') {
        const nextPalette = LINE_PALETTE[this.unlockedLineCount];
        targetPreview = nextPalette ? `解锁 ${nextPalette.name} 并配发 1 列列车` : '解锁新轨道线';
      } else if (u.id === 'express_train') {
        targetPreview = busyLine ? `立即投放至最忙线路 · ${busyLine.shortName}` : '加入待命列车池（建线即刻发车）';
      } else if (u.id === 'carriage') {
        targetPreview = busyTrainLine ? `自动挂载至 ${busyTrainLine.shortName} 最忙列车` : '加入待命车厢池（自动挂载）';
      } else if (u.id === 'interchange') {
        if (busyStation) {
          const shapeName = SHAPE_MAP[busyStation.shape]?.name || busyStation.shape;
          targetPreview = `扩建最繁忙站点 · #${busyStation.id} ${shapeName}`;
        }
      } else if (u.id === 'tunnels') {
        targetPreview = `桥梁总量 ${this.totalTunnels} → ${this.totalTunnels + 2}`;
      }
      return {
        ...u,
        targetPreview,
      };
    });
  }

  hasMainRoute() {
    if (this.stations.length < 2) return false;
    const routing = this._ensureRoutingCache();
    if (routing.mainRoute === undefined) {
      routing.mainRoute = hasRouteBetween(routing, this.stations[0].id, this.stations[1].id);
    }
    return routing.mainRoute;
  }

  _triggerWeeklyDraft() {
    this.week += 1;
    const choices = this._buildWeeklyChoices();
    const weeklyDelivered = this.weeklyDelivered;
    const mainRouteOpen = weeklyDelivered > 0 && this.hasMainRoute();
    if (mainRouteOpen) this.connectedWeeks += 1;
    this.weeklyDelivered = 0;

    this.phase = 'draft';
    this.paused = true;
    this.weeklyDraft = {
      completedWeek: this.week - 1,
      nextWeek: this.week,
      weeklyDelivered,
      mainRouteOpen,
      connectedWeeks: this.connectedWeeks,
      choices,
    };

    this._emit('week_complete', {
      completedWeek: this.week - 1,
      nextWeek: this.week,
      weeklyDelivered,
      mainRouteOpen,
      connectedWeeks: this.connectedWeeks,
      choices,
    });
  }

  /**
   * 采纳每周里程碑三选一升级方案
   * @param {'new_line'|'express_train'|'carriage'|'interchange'|'tunnels'} upgradeId
   * @param {{ lineId?: number, stationId?: number }} options
   */
  applyWeeklyUpgrade(upgradeId, options = {}) {
    if (!UPGRADE_MAP[upgradeId]) {
      return { ok: false, reason: 'unknown_upgrade' };
    }
    if (this.phase === 'draft' && this.weeklyDraft) {
      const allowed = this.weeklyDraft.choices.some((c) => c.id === upgradeId);
      if (!allowed) {
        return { ok: false, reason: 'not_in_draft' };
      }
    }

    let detail = '';
    let targetId = null;

    if (upgradeId === 'new_line') {
      const locked = this.lines.find((l) => !l.unlocked);
      if (!locked) return { ok: false, reason: 'max_lines' };
      locked.unlocked = true;
      this.totalLocomotives += 1;
      this.activeLineId = locked.id;
      targetId = locked.id;
      detail = `已解锁 ${locked.name} 并新增 1 列列车`;
    } else if (upgradeId === 'express_train') {
      this.totalExpressTrains += 1;
      const targetLine = options.lineId !== undefined
        ? this.getLine(options.lineId)
        : this._pickBusiestLine(false);
      if (targetLine && targetLine.unlocked && targetLine.segments.length > 0) {
        const train = this._createTrainOnLine(targetLine, { isExpress: true, carriages: 0 });
        targetId = targetLine.id;
        detail = `高速快车已投入 ${targetLine.shortName}（1.65× 车速）`;
        this._addEffect('ripple', train.x, train.y, { color: '#38bdf8', radius: 46, duration: 0.9 });
      } else {
        detail = '高速快车已入待命池，开通线路后自动发车';
      }
    } else if (upgradeId === 'carriage') {
      this.totalCarriages += 1;
      const targetLine = options.lineId !== undefined
        ? this.getLine(options.lineId)
        : this._pickBusiestLine(true);
      let attached = false;
      if (targetLine && targetLine.trains.length > 0) {
        const train = [...targetLine.trains]
          .filter((t) => t.carriages < MAX_CARRIAGES_PER_TRAIN)
          .sort((a, b) => a.carriages - b.carriages)[0];
        if (train) {
          train.carriages += 1;
          attached = true;
          targetId = targetLine.id;
          detail = `已为 ${targetLine.shortName} 加挂扩容车厢（载客上限 ${getTrainCapacity(train)}）`;
        }
      }
      if (!attached) {
        // 尝试任意活跃线路上尚未满挂的列车
        for (const l of this.lines) {
          const t = l.trains.find((tr) => tr.carriages < MAX_CARRIAGES_PER_TRAIN);
          if (t) {
            t.carriages += 1;
            attached = true;
            targetId = l.id;
            detail = `已为 ${l.shortName} 加挂扩容车厢（载客上限 ${getTrainCapacity(t)}）`;
            break;
          }
        }
      }
      if (!attached) {
        detail = '扩容车厢已入待命池，发车后自动挂载';
      }
    } else if (upgradeId === 'interchange') {
      const targetStation = options.stationId !== undefined
        ? this.getStation(options.stationId)
        : this._pickBusiestUpgradeableStation();
      if (!targetStation || targetStation.isInterchange) {
        return { ok: false, reason: 'no_station_to_upgrade' };
      }
      targetStation.isInterchange = true;
      targetStation.capacity = INTERCHANGE_CAPACITY;
      if (targetStation.passengers.length <= targetStation.capacity) {
        targetStation.overcrowdTimer = Math.max(0, targetStation.overcrowdTimer * 0.25);
        targetStation.overcrowdRatio = targetStation.overcrowdTimer / OVERCROWD_LIMIT;
        targetStation.wasCritical = false;
      }
      targetId = targetStation.id;
      const shapeName = SHAPE_MAP[targetStation.shape]?.name || targetStation.shape;
      detail = `#${targetStation.id} ${shapeName}已扩建为黄金枢纽（容量 12 · 双倍上下客）`;
      this._addEffect('clutch', targetStation.x, targetStation.y, {
        color: '#e2a84b',
        radius: 64,
        duration: 1.1,
        text: '黄金枢纽!',
      });
    } else if (upgradeId === 'tunnels') {
      this.totalTunnels += 2;
      detail = `桥梁配额 +2（当前可用 ${this.availableTunnels} / ${this.totalTunnels}）`;
    }

    this._invalidateNetwork();
    if (this.phase === 'draft') {
      this.weeklyDraft = null;
      this.phase = 'playing';
      this.paused = false;
    }

    this._emit('upgrade_applied', { upgradeId, detail, targetId });
    return { ok: true, upgradeId, detail, targetId };
  }

  _triggerGameOver(failedStation) {
    this.phase = 'gameover';
    this.paused = true;
    this.failedStationId = failedStation.id;
    const stats = this.getSummaryStats();
    this._emit('gameover', { stationId: failedStation.id, stats });
  }

  // ==========================================================================
  // 一键智能线路建议（纯引擎函数，无 DOM 依赖）
  // ==========================================================================

  findBestConnectionHint() {
    if (this.stations.length < 2) return null;
    const cache = this._ensureRoutingCache();
    const unlockedLines = this.lines.filter((l) => l.unlocked);
    const emptyLine = unlockedLines.find((l) => l.stationIds.length === 0) || null;

    const tryBuildCandidate = (lineId, fromId, toId, priority, reason) => {
      const prev = this.previewConnection(lineId, fromId, toId);
      if (!prev.valid) return null;
      const a = this.getStation(fromId);
      const b = this.getStation(toId);
      const dist = distance(a, b);
      return {
        lineId,
        fromStationId: fromId,
        toStationId: toId,
        action: prev.action,
        tunnelsNeeded: Math.max(0, prev.tunnelDelta),
        canAfford: prev.canAfford,
        reason,
        score: priority - dist * 0.08 - Math.max(0, prev.tunnelDelta) * 28,
      };
    };

    const candidates = [];

    // 1. 最高优先：完全未接入任何线路的孤立站点
    const isolated = this.stations
      .filter((s) => (cache.stationLineMap.get(s.id) || []).length === 0)
      .sort((a, b) => (b.overcrowdRatio - a.overcrowdRatio) || (b.passengers.length - a.passengers.length));

    for (const st of isolated) {
      const shapeName = SHAPE_MAP[st.shape]?.name || st.shape;
      // 1a. 尝试从已开通线路端点延伸至该孤立站（若全线已成环，则顺手插入距该孤立站最近的站旁）
      for (const line of unlockedLines) {
        if (line.stationIds.length >= 2 && !line.isLoop) {
          const headId = line.stationIds[0];
          const tailId = line.stationIds[line.stationIds.length - 1];
          const cHead = tryBuildCandidate(
            line.id,
            headId,
            st.id,
            1050 + st.passengers.length * 40 + st.overcrowdRatio * 300,
            `${line.shortName}延伸至 #${st.id} ${shapeName}，打通未覆盖区域`
          );
          if (cHead) candidates.push(cHead);
          const cTail = tryBuildCandidate(
            line.id,
            tailId,
            st.id,
            1050 + st.passengers.length * 40 + st.overcrowdRatio * 300,
            `${line.shortName}延伸至 #${st.id} ${shapeName}，打通未覆盖区域`
          );
          if (cTail) candidates.push(cTail);
        } else if (line.stationIds.length >= 3 && line.isLoop) {
          let nearestId = line.stationIds[0];
          let nearestD = Infinity;
          for (const sid of line.stationIds) {
            const existing = this.getStation(sid);
            if (!existing) continue;
            const d = distance(existing, st);
            if (d < nearestD) {
              nearestD = d;
              nearestId = sid;
            }
          }
          const cInsert = tryBuildCandidate(
            line.id,
            nearestId,
            st.id,
            960 + st.passengers.length * 40 + st.overcrowdRatio * 300 - line.stationIds.length * 16,
            `${line.shortName}环线顺路接入 #${st.id} ${shapeName}`
          );
          if (cInsert) candidates.push(cInsert);
        }
      }
      // 1b. 若有空闲新线，直接连接孤立站与最近的异形站点
      if (emptyLine) {
        const partners = this.stations
          .filter((other) => other.id !== st.id && other.shape !== st.shape)
          .sort((a, b) => distance(st, a) - distance(st, b))
          .slice(0, 3);
        for (const partner of partners) {
          const pName = SHAPE_MAP[partner.shape]?.name || partner.shape;
          const cNew = tryBuildCandidate(
            emptyLine.id,
            st.id,
            partner.id,
            980 + st.passengers.length * 35 + st.overcrowdRatio * 280,
            `开通 ${emptyLine.shortName} 连接 #${st.id} ${shapeName} ↔ #${partner.id} ${pName}`
          );
          if (cNew) candidates.push(cNew);
        }
      }
    }

    // 2. 次高优先：存在无法送达乘客 或 高拥挤压力站点
    const stressed = [...this.stations].sort(
      (a, b) =>
        (b.overcrowdRatio - a.overcrowdRatio) ||
        (b.passengers.length / b.capacity - a.passengers.length / a.capacity)
    );
    for (const st of stressed.slice(0, 4)) {
      if (st.passengers.length === 0) continue;
      // 统计该站最迫切的目的地形状
      const demand = new Map();
      let unreachableShape = null;
      for (const p of st.passengers) {
        demand.set(p.targetShape, (demand.get(p.targetShape) || 0) + 1);
        if (!Number.isFinite(this.getShortestCostToShape(st.id, p.targetShape))) {
          unreachableShape = p.targetShape;
        }
      }
      const targetShape = unreachableShape || [...demand.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const targetStations = this.stations
        .filter((t) => t.shape === targetShape)
        .sort((a, b) => distance(st, a) - distance(st, b));
      const targetName = SHAPE_MAP[targetShape]?.name || targetShape;
      const stName = SHAPE_MAP[st.shape]?.name || st.shape;
      const urgency = unreachableShape ? 950 : 720 + st.overcrowdRatio * 420 + st.passengers.length * 35;

      for (const tgt of targetStations.slice(0, 2)) {
        if (emptyLine) {
          const c = tryBuildCandidate(
            emptyLine.id,
            st.id,
            tgt.id,
            urgency,
            `开通 ${emptyLine.shortName} 直连 #${st.id} ${stName} → ${targetName}，疏导客流`
          );
          if (c) candidates.push(c);
        }
        for (const line of unlockedLines) {
          if (line.stationIds.length < 2) continue;
          if (line.stationIds.includes(st.id) && !line.stationIds.includes(tgt.id)) {
            const c = tryBuildCandidate(
              line.id,
              st.id,
              tgt.id,
              urgency + 25,
              `${line.shortName}接入 #${tgt.id} ${targetName}，直达化解 #${st.id} 候车积压`
            );
            if (c) candidates.push(c);
          } else if (line.stationIds.includes(tgt.id) && !line.stationIds.includes(st.id)) {
            const c = tryBuildCandidate(
              line.id,
              tgt.id,
              st.id,
              urgency + 25,
              `${line.shortName}接入 #${st.id} ${stName}，直通 ${targetName}`
            );
            if (c) candidates.push(c);
          }
        }
      }
    }

    // 3. 环线提速建议：已有 >= 4 站的非环线首尾闭合形成高效环线
    for (const line of unlockedLines) {
      if (!line.isLoop && line.stationIds.length >= 4) {
        const firstId = line.stationIds[0];
        const lastId = line.stationIds[line.stationIds.length - 1];
        const cLoop = tryBuildCandidate(
          line.id,
          lastId,
          firstId,
          560 + line.stationIds.length * 18,
          `将 ${line.shortName} 首尾闭合成环线，全面提升周转效率`
        );
        if (cLoop) candidates.push(cLoop);
      }
    }

    // 4. 兜底建议：任意未直接相连的近邻异形站
    if (candidates.length === 0) {
      for (const line of unlockedLines) {
        for (const a of this.stations) {
          for (const b of this.stations) {
            if (a.id >= b.id || a.shape === b.shape) continue;
            const c = tryBuildCandidate(
              line.id,
              a.id,
              b.id,
              300,
              `用 ${line.shortName} 连接 #${a.id} 与 #${b.id}，增强路网冗余换乘`
            );
            if (c) candidates.push(c);
          }
        }
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    this.activeHint = {
      lineId: best.lineId,
      fromStationId: best.fromStationId,
      toStationId: best.toStationId,
      action: best.action,
      tunnelsNeeded: best.tunnelsNeeded,
      canAfford: best.canAfford,
      reason: best.reason,
    };
    return this.activeHint;
  }

  /**
   * 直接一键采纳当前智能线路建议（如未计算则先计算）
   */
  applyConnectionHint() {
    const hint = this.activeHint || this.findBestConnectionHint();
    if (!hint) return { ok: false, reason: 'no_hint' };
    const result = this.connectStations(hint.lineId, hint.fromStationId, hint.toStationId);
    return { ...result, hint };
  }

  clearHint() {
    this.activeHint = null;
  }

  // ==========================================================================
  // 内置 AI 托管调度器（纯逻辑，零 DOM 依赖，可独立用于单测与对局托管）
  // ==========================================================================

  /**
   * 在每周三选一扩容时，按当前路网瓶颈评分选出最有利升级方案
   */
  pickBestWeeklyUpgrade() {
    if (this.phase !== 'draft' || !this.weeklyDraft || !this.weeklyDraft.choices.length) return null;
    const cache = this._ensureRoutingCache();
    const isolatedCount = this.stations.filter((s) => (cache.stationLineMap.get(s.id) || []).length === 0).length;
    const maxOvercrowd = this.stations.reduce((m, s) => Math.max(m, s.overcrowdRatio), 0);
    const busiestStation = this._pickBusiestUpgradeableStation();
    const activeLines = this.lines.filter((l) => l.unlocked && l.stationIds.length >= 2);

    let bestId = this.weeklyDraft.choices[0].id;
    let bestScore = -Infinity;

    for (const choice of this.weeklyDraft.choices) {
      let score = 0;
      if (choice.id === 'tunnels') {
        score = this.availableTunnels === 0
          ? 165 + isolatedCount * 20
          : this.availableTunnels <= 1
            ? 125 + isolatedCount * 15
            : 58;
      } else if (choice.id === 'interchange') {
        const pressure = busiestStation
          ? (busiestStation.overcrowdRatio * 90 + (busiestStation.passengers.length / busiestStation.capacity) * 40)
          : 0;
        score = (maxOvercrowd >= 0.3 ? 155 : 95) + pressure + (this.stations.length >= 8 ? 18 : 0);
      } else if (choice.id === 'express_train') {
        score = 132 + activeLines.length * 6;
      } else if (choice.id === 'new_line') {
        score = (this.unlockedLineCount < 4 || this.stations.length >= this.unlockedLineCount * 3) ? 142 : 88;
      } else if (choice.id === 'carriage') {
        score = activeLines.length > 0 ? 112 : 70;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = choice.id;
      }
    }
    return bestId;
  }

  /**
   * 执行一步 AI 自主调度：每周选卡 → 接驳孤立站 → 打通不可达客流 → 增派机车/车厢 → 合理闭环 → 疏导过载站
   */
  stepAiDispatch() {
    if (this.phase === 'draft' && this.weeklyDraft) {
      this.usedAi = true;
      const upgradeId = this.pickBestWeeklyUpgrade();
      if (!upgradeId) return { ok: false, reason: 'no_draft_choice' };
      const res = this.applyWeeklyUpgrade(upgradeId);
      return { ...res, kind: 'upgrade', upgradeId };
    }

    if (this.phase !== 'playing' || this.stations.length < 2) {
      return { ok: false, reason: 'not_playing' };
    }
    this.usedAi = true;

    const cache = this._ensureRoutingCache();
    const unlockedLines = this.lines.filter((l) => l.unlocked);
    const activeLines = unlockedLines.filter((l) => l.stationIds.length >= 2);
    const emptyLine = unlockedLines.find((l) => l.stationIds.length === 0) || null;

    const scoreConnect = (lineId, fromId, toId, basePriority) => {
      const prev = this.previewConnection(lineId, fromId, toId);
      if (!prev.valid) return null;
      const a = this.getStation(fromId);
      const b = this.getStation(toId);
      const dist = distance(a, b);
      const line = this.getLine(lineId);
      const lengthPenalty = line.stationIds.length * 24;
      return {
        lineId,
        fromId,
        toId,
        action: prev.action,
        score: basePriority - dist * 0.14 - Math.max(0, prev.tunnelDelta) * 55 - lengthPenalty,
      };
    };

    // 1. 最高优先：接驳完全未接入任何线路的孤立站
    const isolated = this.stations
      .filter((s) => (cache.stationLineMap.get(s.id) || []).length === 0)
      .sort((a, b) => (b.overcrowdRatio - a.overcrowdRatio) || (b.passengers.length - a.passengers.length) || (a.id - b.id));

    if (isolated.length > 0) {
      const st = isolated[0];
      const candidates = [];
      const shortestLineLen = activeLines.length > 0
        ? Math.min(...activeLines.map((l) => l.stationIds.length))
        : 0;

      // 1a. 若已有线路普遍较长且仍有空闲线路与列车，从已连网的近邻枢纽新开一条线以分流负载
      if (emptyLine && this.availableTrains > 0) {
        const partners = this.stations
          .filter((other) => other.id !== st.id)
          .sort((a, b) => distance(st, a) - distance(st, b))
          .slice(0, 5);
        for (const partner of partners) {
          const isServed = (cache.stationLineMap.get(partner.id) || []).length > 0;
          const shapeBonus = partner.shape !== st.shape ? 55 : 0;
          const transferBonus = activeLines.length > 0 ? (isServed ? 110 : -120) : 40;
          const splitBonus = shortestLineLen >= 5 ? 140 : (activeLines.length === 0 ? 120 : -45);
          const cand = scoreConnect(emptyLine.id, st.id, partner.id, 980 + shapeBonus + transferBonus + splitBonus);
          if (cand) candidates.push(cand);
        }
      }

      // 1b. 从现有线路首尾延伸或环线顺路插站
      for (const line of activeLines) {
        if (!line.isLoop) {
          const headId = line.stationIds[0];
          const tailId = line.stationIds[line.stationIds.length - 1];
          const cH = scoreConnect(line.id, headId, st.id, 1020);
          const cT = scoreConnect(line.id, tailId, st.id, 1020);
          if (cH) candidates.push(cH);
          if (cT) candidates.push(cT);
        }
        // 中途/环线就近插站（尤其是环线或距中段更近的孤立站）
        let nearestId = line.stationIds[0];
        let nearestD = Infinity;
        for (const sid of line.stationIds) {
          const s = this.getStation(sid);
          if (!s) continue;
          const d = distance(s, st);
          if (d < nearestD) {
            nearestD = d;
            nearestId = sid;
          }
        }
        const cIns = scoreConnect(line.id, nearestId, st.id, line.isLoop ? 965 : 920);
        if (cIns) candidates.push(cIns);
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        const pick = candidates[0];
        const res = this.connectStations(pick.lineId, pick.fromId, pick.toId);
        if (res.ok) return { ...res, kind: 'connect_isolated', fromId: pick.fromId, toId: pick.toId };
      }
    }

    // 2. 打通不可达客流（多连通分量之间建立换乘桥）
    const unreachableNeeds = [];
    for (const st of this.stations) {
      for (const p of st.passengers) {
        if (!Number.isFinite(this.getShortestCostToShape(st.id, p.targetShape))) {
          unreachableNeeds.push({ st, targetShape: p.targetShape });
          break;
        }
      }
    }
    if (unreachableNeeds.length > 0) {
      const { st, targetShape } = unreachableNeeds[0];
      const targets = this.stations
        .filter((t) => t.shape === targetShape)
        .sort((a, b) => distance(st, a) - distance(st, b))
        .slice(0, 3);
      const candidates = [];
      for (const tgt of targets) {
        if (emptyLine && this.availableTrains > 0) {
          const c = scoreConnect(emptyLine.id, st.id, tgt.id, 950);
          if (c) candidates.push(c);
        }
        for (const line of activeLines) {
          if (line.stationIds.includes(st.id) && !line.stationIds.includes(tgt.id)) {
            const c = scoreConnect(line.id, st.id, tgt.id, 940);
            if (c) candidates.push(c);
          } else if (line.stationIds.includes(tgt.id) && !line.stationIds.includes(st.id)) {
            const c = scoreConnect(line.id, tgt.id, st.id, 940);
            if (c) candidates.push(c);
          }
        }
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        const pick = candidates[0];
        const res = this.connectStations(pick.lineId, pick.fromId, pick.toId);
        if (res.ok) return { ...res, kind: 'bridge_unreachable', fromId: pick.fromId, toId: pick.toId };
      }
    }

    // 3. 立即挂载待命车厢
    if (this.availableCarriages > 0 && activeLines.length > 0) {
      const busyTrainLine = this._pickBusiestLine(true);
      if (busyTrainLine) {
        const res = this.attachCarriageToLine(busyTrainLine.id);
        if (res.ok) return { ...res, kind: 'attach_carriage' };
      }
    }

    // 4. 增派待命列车至最繁忙线路（若有空闲新线等待后续扩张，尽量保留 1 列；危机或长线则立即投入）
    if (this.availableTrains > 0 && activeLines.length > 0) {
      const busyLine = this._pickBusiestLine(false);
      const anyPressure = this.stations.some((s) => s.overcrowdRatio > 0.12 || s.passengers.length >= Math.max(3, s.capacity - 2));
      const shouldDeploy = !emptyLine
        || this.availableTrains >= 2
        || anyPressure
        || (busyLine && busyLine.stationIds.length >= 4);
      if (busyLine && shouldDeploy) {
        const res = this.assignTrainToLine(busyLine.id, true);
        if (res.ok) return { ...res, kind: 'deploy_train' };
      }
    }

    // 5. 条件成熟时将紧凑的 4~7 站非环线闭合成双向环线
    for (const line of activeLines) {
      if (line.isLoop || line.stationIds.length < 4 || line.stationIds.length > 7) continue;
      const firstId = line.stationIds[0];
      const lastId = line.stationIds[line.stationIds.length - 1];
      const a = this.getStation(firstId);
      const b = this.getStation(lastId);
      if (!a || !b || distance(a, b) > 460) continue;
      const prev = this.previewConnection(line.id, lastId, firstId);
      if (prev.valid && (prev.tunnelDelta <= 0 || (prev.tunnelDelta === 1 && this.availableTunnels >= 2))) {
        const res = this.connectStations(line.id, lastId, firstId);
        if (res.ok) return { ...res, kind: 'close_loop' };
      }
    }

    // 6. 高压站紧急分流（候车超容或过载计时 >= 30% 时引入新线/第二条线路直达疏导）
    const critical = this.stations
      .filter((s) => s.overcrowdRatio >= 0.3 || s.passengers.length >= s.capacity)
      .sort((a, b) => (b.overcrowdRatio - a.overcrowdRatio) || (b.passengers.length - a.passengers.length));

    if (critical.length > 0) {
      const st = critical[0];
      const demand = new Map();
      for (const p of st.passengers) {
        demand.set(p.targetShape, (demand.get(p.targetShape) || 0) + 1);
      }
      const topEntry = [...demand.entries()].sort((a, b) => b[1] - a[1])[0];
      if (topEntry) {
        const topShape = topEntry[0];
        const targets = this.stations
          .filter((t) => t.shape === topShape)
          .sort((a, b) => distance(st, a) - distance(st, b))
          .slice(0, 2);
        const candidates = [];
        for (const tgt of targets) {
          if (emptyLine && this.availableTrains > 0) {
            const c = scoreConnect(emptyLine.id, st.id, tgt.id, 920);
            if (c) candidates.push(c);
          }
          for (const line of activeLines) {
            if (line.stationIds.length > 7) continue;
            if (!line.stationIds.includes(st.id) && line.stationIds.includes(tgt.id)) {
              const c = scoreConnect(line.id, tgt.id, st.id, 860);
              if (c) candidates.push(c);
            }
          }
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => b.score - a.score);
          const pick = candidates[0];
          const res = this.connectStations(pick.lineId, pick.fromId, pick.toId);
          if (res.ok) return { ...res, kind: 'relief_overcrowd', fromId: pick.fromId, toId: pick.toId };
        }
      }
    }

    return { ok: false, reason: 'healthy' };
  }

  // ==========================================================================
  // 视觉微效 & 状态快照（供纯 Canvas 渲染器只读消费）
  // ==========================================================================

  _addEffect(type, x, y, extra = {}) {
    this.effects.push({
      type,
      x,
      y,
      age: 0,
      duration: extra.duration || 0.9,
      color: extra.color || '#e2a84b',
      radius: extra.radius || 40,
      text: extra.text || '',
    });
    if (this.effects.length > 40) {
      this.effects.splice(0, this.effects.length - 40);
    }
  }

  getSummaryStats() {
    const activeLineCount = this.lines.filter((l) => l.stationIds.length >= 2).length;
    const loopLineCount = this.lines.filter((l) => l.isLoop).length;
    const interchangeCount = this.stations.filter((s) => s.isInterchange).length;
    const failedStation = this.failedStationId ? this.getStation(this.failedStationId) : null;

    return {
      mapId: this.map.id,
      mapName: this.map.name,
      mode: this.mode,
      dailyKey: this.dailyKey,
      usedAi: this.usedAi,
      score: this.score,
      day: this.day,
      week: this.week,
      dayName: DAY_NAMES[(this.day - 1) % DAYS_PER_WEEK],
      connectedWeeks: this.connectedWeeks,
      elapsedSeconds: Math.round(this.elapsedTime),
      peakPassengersPerMinute: this.peakPassengersPerMinute,
      clutchSaves: this.clutchSaves,
      stationCount: this.stations.length,
      activeLineCount,
      loopLineCount,
      interchangeCount,
      tunnelsUsed: this.usedTunnels,
      totalTunnels: this.totalTunnels,
      failedStation: failedStation
        ? {
            id: failedStation.id,
            shape: failedStation.shape,
            shapeName: SHAPE_MAP[failedStation.shape]?.name || failedStation.shape,
            waiting: failedStation.passengers.length,
          }
        : null,
    };
  }

  getSnapshot() {
    return {
      phase: this.phase,
      paused: this.paused,
      speed: this.speed,
      mode: this.mode,
      dailyKey: this.dailyKey,
      usedAi: this.usedAi,
      map: this.map,
      elapsedTime: this.elapsedTime,
      day: this.day,
      week: this.week,
      dayName: DAY_NAMES[(this.day - 1) % DAYS_PER_WEEK],
      connectedWeeks: this.connectedWeeks,
      dayProgress: this.dayProgress,
      score: this.score,
      clutchSaves: this.clutchSaves,
      totalConnectionsEver: this.totalConnectionsEver,
      activeLineId: this.activeLineId,
      failedStationId: this.failedStationId,
      resources: {
        unlockedLines: this.unlockedLineCount,
        totalLines: this.lines.length,
        availableTunnels: this.availableTunnels,
        usedTunnels: this.usedTunnels,
        totalTunnels: this.totalTunnels,
        availableTrains: this.availableTrains,
        availableRegularTrains: this.availableRegularTrains,
        availableExpressTrains: this.availableExpressTrains,
        availableCarriages: this.availableCarriages,
        totalLocomotives: this.totalLocomotives,
        totalExpressTrains: this.totalExpressTrains,
        totalCarriages: this.totalCarriages,
      },
      stations: this.stations.map((s) => ({
        id: s.id,
        shape: s.shape,
        x: s.x,
        y: s.y,
        isInterchange: s.isInterchange,
        capacity: s.capacity,
        passengers: s.passengers.map((p) => ({ id: p.id, targetShape: p.targetShape })),
        overcrowdTimer: s.overcrowdTimer,
        rescueSeconds: s.passengers.length > s.capacity
          ? Math.max(0, Math.ceil(OVERCROWD_LIMIT - s.overcrowdTimer)) : null,
        overcrowdRatio: s.overcrowdRatio,
        spawnAge: s.spawnAge,
        pulse: s.pulse,
      })),
      lines: this.lines.map((l) => ({
        id: l.id,
        name: l.name,
        shortName: l.shortName,
        color: l.color,
        glow: l.glow,
        dark: l.dark,
        unlocked: l.unlocked,
        stationIds: [...l.stationIds],
        isLoop: l.isLoop,
        tunnelsUsed: l.tunnelsUsed,
        segments: l.segments.map((seg) => ({
          fromId: seg.fromId,
          toId: seg.toId,
          points: seg.points,
          length: seg.length,
          crossings: seg.crossings,
          tunnels: seg.tunnels,
        })),
        trains: l.trains.map((t) => ({
          id: t.id,
          lineId: t.lineId,
          isExpress: t.isExpress,
          carriages: t.carriages,
          capacity: getTrainCapacity(t),
          segmentIndex: t.segmentIndex,
          t: t.t,
          direction: t.direction,
          x: t.x,
          y: t.y,
          angle: t.angle,
          passengers: t.passengers.map((p) => ({ id: p.id, targetShape: p.targetShape })),
          trail: [...t.trail],
        })),
      })),
      weeklyDraft: this.weeklyDraft,
      activeHint: this.activeHint,
      effects: this.effects.map((fx) => ({ ...fx })),
    };
  }
}
