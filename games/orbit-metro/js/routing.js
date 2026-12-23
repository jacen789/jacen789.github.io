export function buildRoutingCache(lines, stations) {
  const activeLines = lines.filter((l) => l.stationIds.length >= 2 && l.trains.length > 0);
  const stationLineMap = new Map();
  for (const st of stations) {
    stationLineMap.set(st.id, []);
  }

  // 预构建每条活跃线路的有向图邻接（支持单向环线、双向环线与直线折返）
  const lineReverseAdj = new Map(); // lineId -> Map(toStationId -> Set(fromStationId))
  const lineForwardAdj = new Map(); // lineId -> Map(fromStationId -> Set(toStationId))

  for (const line of activeLines) {
    const rev = new Map();
    const fwd = new Map();
    const addDirEdge = (u, v) => {
      if (!fwd.has(u)) fwd.set(u, new Set());
      fwd.get(u).add(v);
      if (!rev.has(v)) rev.set(v, new Set());
      rev.get(v).add(u);
    };

    const ids = line.stationIds;
    for (const sid of ids) {
      if (stationLineMap.has(sid)) {
        stationLineMap.get(sid).push(line.id);
      }
    }

    if (line.isLoop) {
      const hasFwd = line.trains.some((t) => t.direction >= 0);
      const hasBwd = line.trains.some((t) => t.direction < 0);
      for (let i = 0; i < ids.length; i += 1) {
        const u = ids[i];
        const v = ids[(i + 1) % ids.length];
        if (hasFwd) addDirEdge(u, v);
        if (hasBwd) addDirEdge(v, u);
      }
    } else {
      for (let i = 0; i < ids.length - 1; i += 1) {
        const u = ids[i];
        const v = ids[i + 1];
        addDirEdge(u, v);
        addDirEdge(v, u);
      }
    }

    lineReverseAdj.set(line.id, rev);
    lineForwardAdj.set(line.id, fwd);
  }

  const shapesPresent = [...new Set(stations.map((s) => s.shape))];
  const distPlatform = {}; // shape -> Map(stationId -> cost)
  const distOnLine = {};   // shape -> Map(stationId -> Map(lineId -> cost))

  for (const shape of shapesPresent) {
    const platMap = new Map();
    const onLineMap = new Map();
    for (const st of stations) {
      platMap.set(st.id, Infinity);
      onLineMap.set(st.id, new Map());
    }

    // 状态键编码：平台 'p:<sid>'，线路 'l:<sid>:<lid>'
    const pq = [];
    const pushNode = (kind, sid, lid, cost) => {
      pq.push({ kind, sid, lid, cost });
    };

    for (const st of stations) {
      if (st.shape === shape) {
        platMap.set(st.id, 0);
        pushNode('p', st.id, -1, 0);
        const touching = stationLineMap.get(st.id) || [];
        for (const lid of touching) {
          onLineMap.get(st.id).set(lid, 0);
          pushNode('l', st.id, lid, 0);
        }
      }
    }

    // 小规模路由图（状态数有限）使用轻量最小弹出，零外部依赖且极快
    while (pq.length > 0) {
      let bestIdx = 0;
      for (let i = 1; i < pq.length; i += 1) {
        if (pq[i].cost < pq[bestIdx].cost) bestIdx = i;
      }
      const cur = pq[bestIdx];
      pq[bestIdx] = pq[pq.length - 1];
      pq.pop();

      if (cur.kind === 'p') {
        if (cur.cost > platMap.get(cur.sid)) continue;
        // 反向：从平台 (sid, null) 反向推出到达该站换乘的线路状态 (sid, lid)
        const touching = stationLineMap.get(cur.sid) || [];
        for (const lid of touching) {
          const nextCost = cur.cost + 1.0; // 换乘下车微惩罚
          const lineCostMap = onLineMap.get(cur.sid);
          const prev = lineCostMap.has(lid) ? lineCostMap.get(lid) : Infinity;
          if (nextCost < prev) {
            lineCostMap.set(lid, nextCost);
            pushNode('l', cur.sid, lid, nextCost);
          }
        }
      } else {
        const curMap = onLineMap.get(cur.sid);
        const recorded = curMap.has(cur.lid) ? curMap.get(cur.lid) : Infinity;
        if (cur.cost > recorded) continue;

        // 反向 1：从站台候车上该线路 (sid, null) -> (sid, lid)
        const boardCost = cur.cost + 0.5;
        if (boardCost < platMap.get(cur.sid)) {
          platMap.set(cur.sid, boardCost);
          pushNode('p', cur.sid, -1, boardCost);
        }

        // 反向 2：沿同一线路向前追溯上一站 prevSid -> cur.sid
        const revAdj = lineReverseAdj.get(cur.lid);
        const prevSet = revAdj ? revAdj.get(cur.sid) : null;
        if (prevSet) {
          for (const prevSid of prevSet) {
            const rideCost = cur.cost + 1.0;
            const prevMap = onLineMap.get(prevSid);
            const old = prevMap.has(cur.lid) ? prevMap.get(cur.lid) : Infinity;
            if (rideCost < old) {
              prevMap.set(cur.lid, rideCost);
              pushNode('l', prevSid, cur.lid, rideCost);
            }
          }
        }
      }
    }

    distPlatform[shape] = platMap;
    distOnLine[shape] = onLineMap;
  }

  return {
    stationLineMap,
    lineForwardAdj,
    distPlatform,
    distOnLine,
  };
}


/** Traverse actual train directions, including transfers at shared platforms. */
export function hasRouteBetween(cache, from, to) {
  const visited = new Set([from]);
  for (const station of visited) {
    if (station === to) return true;
    for (const line of cache.stationLineMap.get(station) || []) {
      const adjacent = cache.lineForwardAdj.get(line)?.get(station);
      if (adjacent) for (const other of adjacent) visited.add(other);
    }
  }
  return false;
}
