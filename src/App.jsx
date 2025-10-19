import React, { useEffect, useMemo, useRef, useState } from 'react'

/**
 * U10 7v7 Positioning Coach – Interactive Pitch (3x3 zones)
 *
 * v5 changes:
 * - Anti-bunching: teammates now repel each other slightly if they get too close.
 * - Exact defensive matchups preserved (RW-LB, LW-RB, ST-CDM, LB-RW, RB-LW, CDM-ST).
 * - Out-of-possession compactness reduced to prevent over-convergence.
 * - Attacking CDM still steps higher when LW/RW holds the ball.
 */

const ROLES_GREEN = [
  { id: 'gk_g', label: 'GK', team: 'green' },
  { id: 'lb_g', label: 'LB', team: 'green' },
  { id: 'rb_g', label: 'RB', team: 'green' },
  { id: 'cdm_g', label: 'CDM', team: 'green' },
  { id: 'lw_g', label: 'LW', team: 'green' },
  { id: 'st_g', label: 'ST', team: 'green' },
  { id: 'rw_g', label: 'RW', team: 'green' },
];

const ROLES_RED = [
  { id: 'gk_r', label: 'GK', team: 'red' },
  { id: 'lb_r', label: 'LB', team: 'red' },
  { id: 'rb_r', label: 'RB', team: 'red' },
  { id: 'cdm_r', label: 'CDM', team: 'red' },
  { id: 'lw_r', label: 'LW', team: 'red' },
  { id: 'st_r', label: 'ST', team: 'red' },
  { id: 'rw_r', label: 'RW', team: 'red' },
];

const BASE_POS_GREEN = {
  GK: { x: 0.06, y: 0.50 },
  LB: { x: 0.22, y: 0.28 },
  RB: { x: 0.22, y: 0.72 },
  CDM: { x: 0.36, y: 0.50 },
  LW: { x: 0.62, y: 0.22 },
  ST: { x: 0.76, y: 0.50 },
  RW: { x: 0.62, y: 0.78 },
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

function mirrorX(p) {
  return { x: 1 - p.x, y: p.y };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function zoneOf(pos) {
  const cx = Math.min(2, Math.max(0, Math.floor(pos.x * 3)));
  const cy = Math.min(2, Math.max(0, Math.floor(pos.y * 3)));
  return { cx, cy };
}

function centerOfZone(cx, cy) {
  return { x: (cx + 0.5) / 3, y: (cy + 0.5) / 3 };
}

// Exact marking map (defending role -> attacking counterpart)
const DEF_MARKS_ATTACK = {
  RW: 'LB',
  LW: 'RB',
  ST: 'CDM',
  LB: 'RW',
  RB: 'LW',
  CDM: 'ST',
  // GK: none
};

function applyTacticalAdjust(base, ballZone, hasBall) {
  let p = { ...base };

  // Compactness: smaller when out of possession to avoid over-bunching
  const colFactor = hasBall ? 0.12 : 0.06;
  const rowFactor = hasBall ? 0.12 : 0.18;

  // Horizontal compactness towards ball column
  const colShift = (ballZone.cx - 1) * colFactor;
  p.x += colShift;

  // Vertical compactness towards ball row
  const zoneCenter = centerOfZone(ballZone.cx, ballZone.cy);
  const toBallRow = zoneCenter.y - p.y;
  p.y += toBallRow * rowFactor;

  return { x: clamp01(p.x), y: clamp01(p.y) };
}

function getTargetForRole(role, team, ballPos, ballZone, possessingTeam, playerState, holderRole) {
  const hasBall = team === possessingTeam;
  let base = BASE_POS_GREEN[role];
  if (team === 'red') base = mirrorX(base);

  let p = applyTacticalAdjust(base, ballZone, hasBall);

  // Role-specific depth (base behaviour)
  const push = hasBall ? 1 : -1;
  const mag = {
    GK: 0.00,
    LB: hasBall ? 0.015 : 0.025,
    RB: hasBall ? 0.015 : 0.025,
    CDM: hasBall ? 0.03 : 0.045,
    LW: hasBall ? 0.05 : 0.07,
    ST: hasBall ? 0.06 : 0.09,
    RW: hasBall ? 0.05 : 0.07,
  }[role];
  const dir = team === 'green' ? 1 : -1;
  p.x = clamp01(p.x + dir * push * mag);

  // Attacking CDM steps higher when possession is wide (LW or RW)
  if (hasBall && role === 'CDM' && (holderRole === 'LW' || holderRole === 'RW')) {
    p.x = clamp01(p.x + (dir * 0.04));
    p.y = lerp(p.y, ballPos.y, 0.15);
  }

  // ---- Exact marking behaviour when OUT of possession ----
  if (!hasBall) {
    const oppTeam = team === 'green' ? 'red' : 'green';
    const counterpartRole = DEF_MARKS_ATTACK[role];
    if (counterpartRole) {
      const opp = Object.values(playerState).find(pp => pp.team === oppTeam && pp.label === counterpartRole);
      if (opp) {
        // Shadow-mark slightly goal-side (avoid standing on top of opponent)
        const goalSideOffset = (team === 'green') ? -0.02 : 0.02; // defend facing your own goal
        const targetX = clamp01(opp.x + goalSideOffset);
        const targetY = opp.y;
        const pressWeight = (role === 'LW' || role === 'ST' || role === 'RW') ? 0.45 : 0.33;
        p.x = lerp(p.x, targetX, pressWeight);
        p.y = lerp(p.y, targetY, pressWeight);
      }
    }
  }

  return p;
}

// Team separation (anti-bunching): apply a small repulsion from close teammates
function applyTeamRepulsion(nextPlayers, team, strength = 0.04, radius = 0.085) {
  const ids = Object.keys(nextPlayers).filter(id => nextPlayers[id].team === team);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = nextPlayers[ids[i]];
      const b = nextPlayers[ids[j]];
      const d = dist(a, b);
      if (d > 0 && d < radius) {
        const push = (radius - d) / radius;
        const ux = (a.x - b.x) / d;
        const uy = (a.y - b.y) / d;
        // Move both away from each other a little
        a.x = clamp01(a.x + ux * strength * push);
        a.y = clamp01(a.y + uy * strength * push);
        b.x = clamp01(b.x - ux * strength * push);
        b.y = clamp01(b.y - uy * strength * push);
      }
    }
  }
}

function useAnimationFrame(callback) {
  const requestRef = useRef();
  const lastRef = useRef(performance.now());
  useEffect(() => {
    const animate = (time) => {
      const dt = (time - lastRef.current) / 1000;
      lastRef.current = time;
      callback(dt);
      requestRef.current = requestAnimationFrame(animate);
    };
    requestRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(requestRef.current);
  }, [callback]);
}

export default function App() {
  const roster = useMemo(() => [...ROLES_GREEN, ...ROLES_RED], []);

  // React state (render)
  const [possessingTeam, _setPossessingTeam] = useState('green');
  const [autoPass, _setAutoPass] = useState(false);
  const [speed, _setSpeed] = useState(0.9);
  const [ball, _setBall] = useState({ x: 0.36, y: 0.5 });
  const [pass, _setPass] = useState(null);
  const [playerState, _setPlayerState] = useState(() => {
    const init = {};
    for (const p of roster) {
      const role = p.label;
      const base = p.team === 'green' ? BASE_POS_GREEN[role] : mirrorX(BASE_POS_GREEN[role]);
      init[p.id] = { x: base.x, y: base.y, label: role, team: p.team };
    }
    return init;
  });
  const [isRunning, _setIsRunning] = useState(true);

  // Refs for smooth animation
  const possessingTeamRef = useRef(possessingTeam);
  const autoPassRef = useRef(false);
  const speedRef = useRef(0.9);
  const ballRef = useRef(ball);
  const passRef = useRef(pass);
  const playerStateRef = useRef(playerState);
  const isRunningRef = useRef(true);

  const setPossessingTeam = (v) => { possessingTeamRef.current = (typeof v === 'function' ? v(possessingTeamRef.current) : v); _setPossessingTeam(possessingTeamRef.current); };
  const setAutoPass      = (v) => { autoPassRef.current = (typeof v === 'function' ? v(autoPassRef.current) : v); _setAutoPass(autoPassRef.current); };
  const setSpeed         = (v) => { speedRef.current = (typeof v === 'function' ? v(speedRef.current) : v); _setSpeed(speedRef.current); };
  const setBall          = (v) => { ballRef.current = (typeof v === 'function' ? v(ballRef.current) : v); _setBall(ballRef.current); };
  const setPass          = (v) => { passRef.current = (typeof v === 'function' ? v(passRef.current) : v); _setPass(passRef.current); };
  const setPlayerState   = (v) => { playerStateRef.current = (typeof v === 'function' ? v(playerStateRef.current) : v); _setPlayerState(playerStateRef.current); };
  const setIsRunning     = (v) => { isRunningRef.current = (typeof v === 'function' ? v(isRunningRef.current) : v); _setIsRunning(isRunningRef.current); };

  const ballZone = () => zoneOf(ballRef.current);

  const holderId = () => {
    let best = null;
    let bestD = 1e9;
    for (const p of roster) {
      const ps = playerStateRef.current[p.id];
      if (ps.team !== possessingTeamRef.current) continue;
      const d = dist(ps, ballRef.current);
      if (d < bestD) { bestD = d; best = p.id; }
    }
    return best;
  };

  const holderRole = () => {
    const hid = holderId();
    if (!hid) return null;
    return playerStateRef.current[hid]?.label || null;
  };

  // Animation loop
  const autoPassCooldownRef = useRef(0);

  useAnimationFrame((dt) => {
    if (!isRunningRef.current) return;

    const hRole = holderRole();

    // Player movement toward targets (with exact marking and anti-bunching)
    const targets = {};
    for (const p of roster) {
      targets[p.id] = getTargetForRole(
        p.label, p.team, ballRef.current, ballZone(), possessingTeamRef.current, playerStateRef.current, hRole
      );
    }
    const nextPlayers = { ...playerStateRef.current };
    const t = 1 - Math.pow(1 - speedRef.current, Math.max(1, dt * 60));
    for (const id in nextPlayers) {
      const p = nextPlayers[id];
      const tgt = targets[id];
      p.x = lerp(p.x, tgt.x, t);
      p.y = lerp(p.y, tgt.y, t);
    }

    // Apply team repulsion to avoid bunching
    applyTeamRepulsion(nextPlayers, 'green', 0.035, 0.085);
    applyTeamRepulsion(nextPlayers, 'red',   0.035, 0.085);

    // Ball movement: linear speed
    let nextBall = { ...ballRef.current };
    if (passRef.current) {
      const target = nextPlayers[passRef.current.toId];
      if (target) {
        const speedUnitsPerSec = 0.45;
        const maxStep = speedUnitsPerSec * dt;
        const d = dist(nextBall, target);
        if (d <= maxStep) {
          nextBall = { x: target.x, y: target.y };
          setPossessingTeam(target.team);
          setPass(null);
          autoPassCooldownRef.current = 0.6;
        } else {
          const dx = (target.x - nextBall.x) / d;
          const dy = (target.y - nextBall.y) / d;
          nextBall = { x: nextBall.x + dx * maxStep, y: nextBall.y + dy * maxStep };
        }
      } else {
        setPass(null);
      }
    }

    // Auto Pass
    if (autoPassRef.current && !passRef.current) {
      autoPassCooldownRef.current -= dt;
      if (autoPassCooldownRef.current <= 0) {
        const team = possessingTeamRef.current;
        const mates = roster.filter((p) => playerStateRef.current[p.id].team === team);
        const hid = holderId();
        const candidates = mates.filter((p) => p.id !== hid);
        if (candidates.length > 0) {
          candidates.sort((a, b) =>
            dist(playerStateRef.current[b.id], nextBall) - dist(playerStateRef.current[a.id], nextBall)
          );
          const choice = candidates[Math.floor(Math.random() * Math.min(3, candidates.length))];
          if (choice) {
            setPass({ toId: choice.id });
            autoPassCooldownRef.current = 1.8;
          }
        } else {
          autoPassCooldownRef.current = 1.0;
        }
      }
    }

    setPlayerState(nextPlayers);
    setBall(nextBall);
  });

  // UI
  const onPlayerClick = (id) => {
    const p = playerStateRef.current[id];
    if (!p) return;
    if (p.team !== possessingTeamRef.current) return;
    if (passRef.current) return;
    setPass({ toId: id });
  };

  const resetPositions = () => {
    setPossessingTeam('green');
    setBall({ x: BASE_POS_GREEN.CDM.x, y: BASE_POS_GREEN.CDM.y });
    setPass(null);
    const next = {};
    for (const rr of roster) {
      const base = rr.team === 'green' ? BASE_POS_GREEN[rr.label] : mirrorX(BASE_POS_GREEN[rr.label]);
      next[rr.id] = { x: base.x, y: base.y, label: rr.label, team: rr.team };
    }
    setPlayerState(next);
  };

  const switchPossession = () => {
    const nextTeam = possessingTeamRef.current === 'green' ? 'red' : 'green';
    let best = null, bestD = 1e9;
    for (const p of roster) {
      const ps = playerStateRef.current[p.id];
      if (ps.team !== nextTeam) continue;
      const d = dist(ps, ballRef.current);
      if (d < bestD) { bestD = d; best = p.id; }
    }
    if (best) {
      const pos = playerStateRef.current[best];
      setBall({ x: pos.x, y: pos.y });
    }
    setPass(null);
    setPossessingTeam(nextTeam);
    autoPassCooldownRef.current = 0.6;
  };

  const toCss = (p) => ({ left: `${p.x * 100}%`, top: `${p.y * 100}%` });

  // Derived for render
  const holder = useMemo(() => {
    const hid = (() => {
      let best = null;
      let bestD = 1e9;
      for (const p of roster) {
        const ps = playerState[p.id];
        if (!ps || ps.team !== possessingTeam) continue;
        const d = dist(ps, ball);
        if (d < bestD) { bestD = d; best = p.id; }
      }
      return best;
    })();
    return hid;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerState, ball, possessingTeam]);

  return (
    <div className="w-full min-h-screen bg-emerald-50 text-slate-900 flex flex-col items-center py-6">
      <div className="max-w-5xl w-full px-4">
        <h1 className="text-2xl sm:text-3xl font-semibold mb-2">U10 7v7 Positioning Coach</h1>
        <p className="text-sm sm:text-base mb-4 leading-relaxed">
          <span className="font-semibold text-emerald-700">Green</span> is Yetkin's team,
          <span className="font-semibold text-red-600"> Red</span> is the opponent. The pitch is split into 3×3 zones.
          Players compact toward the ball side and adjust their depth depending on who has the ball.
          Click a player from the team in possession to pass. Turn on <em>Auto Pass</em> to watch patterns.
        </p>

        <div className="flex flex-wrap gap-2 items-center mb-3">
          <button onClick={() => setIsRunning((v) => !v)} className="px-3 py-1.5 rounded-2xl shadow bg-white hover:shadow-md border">
            {isRunningRef.current ? 'Pause' : 'Play'}
          </button>
          <button onClick={resetPositions} className="px-3 py-1.5 rounded-2xl shadow bg-white hover:shadow-md border">Reset</button>
          <button onClick={switchPossession} className="px-3 py-1.5 rounded-2xl shadow bg-white hover:shadow-md border">Switch Possession</button>
          <label className="flex items-center gap-2 px-3 py-1.5 rounded-2xl shadow bg-white border cursor-pointer">
            <input type="checkbox" className="mr-1" checked={autoPassRef.current} onChange={(e) => setAutoPass(e.target.checked)} />
            Auto Pass
          </label>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl shadow bg-white border">
            <span className="text-xs">Movement</span>
            <input
              type="range"
              min={0.3}
              max={0.98}
              step={0.01}
              value={speedRef.current}
              onChange={(e) => setSpeed(parseFloat(e.target.value))}
            />
            <span className="text-xs">{speedRef.current.toFixed(2)}</span>
          </div>
          <div className="ml-auto text-xs sm:text-sm px-3 py-1.5 rounded-2xl bg-white border shadow">
            Possession: <span className={possessingTeam === 'green' ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>{possessingTeam.toUpperCase()}</span>
          </div>
        </div>

        <div className="relative w-full aspect-[16/10] bg-emerald-900 rounded-3xl overflow-hidden shadow-lg">
          <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
            {Array.from({ length: 3 }).map((_, cy) => (
              Array.from({ length: 3 }).map((__, cx) => (
                <div key={`${cx}-${cy}`} className="relative border border-emerald-700/60">
                  <div className="absolute top-1 left-1 text-[10px] text-emerald-200/70 select-none">{cx + 1},{cy + 1}</div>
                </div>
              ))
            ))}
          </div>

          <div className="absolute left-1/2 top-0 -translate-x-1/2 h-full w-px bg-emerald-700/60" />

          {([...ROLES_GREEN, ...ROLES_RED]).map((r) => {
            const p = playerState[r.id];
            const isHolder = (r.id === (holder || '')) && (possessingTeam === p.team) && !pass;
            return (
              <button
                key={r.id}
                onClick={() => onPlayerClick(r.id)}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={toCss(p)}
                title={`${p.label} (${p.team})`}
              >
                <div className="relative">
                  <div
                    className={`w-4 h-4 rounded-full ring-2 ${p.team === 'green' ? 'bg-emerald-400 ring-emerald-100' : 'bg-red-500 ring-red-100'} ${isHolder ? 'scale-110' : ''}`}
                  />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-5 text-[10px] px-1.5 py-0.5 rounded bg-black/50 text-white whitespace-nowrap">
                    {p.label}
                  </div>
                </div>
              </button>
            );
          })}

          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow"
            style={toCss(pass ? ball : (playerState[holder] || ball))}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="flex items-center gap-2 bg-white/70 rounded-xl p-2 border">
            <div className="w-3 h-3 rounded-full bg-emerald-400" /> <span>Yetkin's Team (Green)</span>
          </div>
          <div className="flex items-center gap-2 bg-white/70 rounded-xl p-2 border">
            <div className="w-3 h-3 rounded-full bg-red-500" /> <span>Opponents (Red)</span>
          </div>
          <div className="col-span-2 flex items-center gap-2 bg-white/70 rounded-xl p-2 border">
            <div className="w-3 h-3 rounded-full bg-white border" /> <span>Ball</span>
          </div>
        </div>

        <div className="mt-4 text-xs sm:text-sm text-slate-700 bg-white rounded-2xl p-3 border">
          <p className="mb-1 font-medium">Tips</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>As the ball moves across the 3×3 grid, players shift to stay compact on the ball side.</li>
            <li>Out of possession, each player marks their exact counterpart; small team repulsion prevents bunching.</li>
            <li>Click a player to pass. Turn on <em>Auto Pass</em> to observe patterns without clicking.</li>
            <li>The <em>Movement</em> slider controls how quickly players move toward their targets.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
