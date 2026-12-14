import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { createRobotShell } from './robot-shell';
import { useScenarioTime } from './scenario-time.jsx';
import { salesScenarioDurations } from '../hr-packs';

// Sales Pack meeting room. One clay-style room, five scenarios of at most 8 s,
// and a camera that glides to a different shot for each scenario.
const VISUALS = ['pipeline', 'followup', 'suggest', 'invoice', 'reports'];
const C = {
  bg: '#e6e8ed', wall: '#eef0f3', floor: '#e9ebef', rug: '#dadee5', table: '#c3ab91', chair: '#c9b29a',
  leg: '#9aa3b0', frame: '#b8bfc9', slate: '#3d4856', slateCell: '#4a5666', ink: '#303945', muted: '#738298',
  blue: '#7f9cc0', amber: '#e3a560', lavender: '#b4a7d6', mint: '#8fcfae', grey: '#aab3bf',
};
const FONT = '"Archivo","Noto Sans TC","Noto Sans CJK TC","PingFang TC",sans-serif';

// Text that appears inside the room (copy from sales-pack-copy.md where it exists).
const TEXT = {
  zh: {
    pipeline: '商機總覽', pipelineValue: '進行中商機金額',
    kpi: ['進行中商機數', '合約審閱中', '待用印', '待開立發票'],
    pill: '進行中商機金額  NT$48.6M', statusPill: '合約審閱 4 · 待用印 2 · 待開票 3',
    win: '成交機率', best: '最高成交率',
    suggest: '信件更新建議', dialogTitle: '更新建議', dialogBody: '科技公司 · 階段 → 合約審閱', skip: '略過', confirm: '確認', applied: '✓ 更新套用完成',
    invoice: '發票期別追蹤', week: ['日', '一', '二', '三', '四', '五', '六'],
    paid: '✓ 科技公司 第 1 期 · 已收款', issued: '✓ 物流公司 第 1 期 · 已開立',
    processing: '整理中…', reports: '週報 · 月報', checklist: ['週報摘要', '月報四類', '匯出就緒'],
    deals: ['科技公司', '生醫公司', '物流公司'],
    legend: [['進行中商機', 23], ['合約審閱', 4], ['待用印', 2], ['待開票', 3]],
  },
  en: {
    pipeline: 'Pipeline overview', pipelineValue: 'Open pipeline value',
    kpi: ['Open opportunities', 'Contract review', 'Awaiting seal', 'Invoice to issue'],
    pill: 'Open pipeline value  NT$48.6M', statusPill: 'Contract review 4 · Awaiting seal 2 · Invoice to issue 3',
    win: 'Win probability', best: 'Highest win rate',
    suggest: 'Suggested updates', dialogTitle: 'Suggested update', dialogBody: 'Tech company · Stage → Contract review', skip: 'Skip', confirm: 'Confirm', applied: '✓ Update applied',
    invoice: 'Invoice tracking', week: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    paid: '✓ Tech company · Instalment 1 · Paid', issued: '✓ Logistics company · Instalment 1 · Issued',
    processing: 'Preparing…', reports: 'Weekly · Monthly', checklist: ['Weekly summary', 'Monthly: 4 groups', 'Ready to export'],
    deals: ['Tech company', 'Biotech company', 'Logistics company'],
    legend: [['Open opportunities', 23], ['Contract review', 4], ['Awaiting seal', 2], ['Invoice to issue', 3]],
  },
};

// Camera shot per scenario: position → target. Each one frames the room differently.
const SHOTS = [
  { p: [6.89, 5.37, 10.12], t: [0.3, 1.1, -0.8] },   // 01 wide establishing (storyboard framing), board + pie
  { p: [4.4, 3.1, 8.0], t: [0.95, 1.45, -1.3] },   // 02 low and frontal on the bar chart
  { p: [7.3, 3.5, 4.9], t: [1.25, 1.45, -1.35] },   // 03 swung right, along the envelope arc
  { p: [5.0, 7.4, 6.9], t: [0.85, 0.95, -0.95] },   // 04 high angle over calendar and cards
  { p: [3.0, 2.9, 7.2], t: [0.9, 1.6, -1.6] },    // 05 close push on the report board
];
const MOVE = 1.5;
const ZOOM0 = { p: [2.82, 3.61, 3.25], t: [-0.35, 1.55, -2.0] }; // 01 close-up on the board
const ZOOM_PIE = { p: [5.3, 3.0, 2.9], t: [2.3, 1.15, -2.2] }; // 01 close-up on the pie + legend
// Scenario 01 beats, in seconds (whole scenario is 8 s).
const B0 = {
  toBoard: [.4, 1.5], count: 1.5, landed: 2.6, nod: [2.7, 3.35], pointBoard: [2.0, 3.3],
  toPie: [3.1, 4.4], pie: 3.6, legend: 4.8, pointPie: [4.5, 5.8], nod2: [4.9, 5.5],
  toWide: [5.9, 7.2], hop: 7.2,
};
const smoother = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10));
const swin = (t, [a, b]) => smoother((t - a) / (b - a)); // seconds the camera takes to glide to a new shot

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const win = (t, a, b) => ease((t - a) / (b - a));
const mix = (a, b, k) => a + (b - a) * k;
const pop = (t, a, d = .45) => { // 0→1 with a little overshoot
  const k = Math.min(1, Math.max(0, (t - a) / d));
  return k <= 0 ? 0 : 1 + Math.sin(k * Math.PI) * .12 * (1 - k * .3) - (1 - k) ** 3;
};
const lerpColor = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

const Clock = createContext(null);
const useClock = () => useContext(Clock);

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(ctx, s, x, y, size, color, { weight = 500, align = 'left', alpha = 1 } = {}) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillText(s, x, y); ctx.restore();
}
function fit(ctx, s, w, h, max, color, weight = 600) {
  // Centre one line in a pill, shrinking the type until it fits.
  let size = max; ctx.font = `${weight} ${size}px ${FONT}`;
  while (size > 18 && ctx.measureText(s).width > w - 110) { size -= 2; ctx.font = `${weight} ${size}px ${FONT}`; }
  text(ctx, s, w / 2, h / 2 + size * .3 - 6, size, color, { weight, align: 'center' });
}
function check(ctx, cx, cy, s, color, width) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(cx - s * .5, cy); ctx.lineTo(cx - s * .12, cy + s * .38); ctx.lineTo(cx + s * .55, cy - s * .38); ctx.stroke(); ctx.restore();
}
function envelope(ctx, cx, cy, w, h, alpha = 1, color = C.blue) {
  ctx.save(); ctx.globalAlpha *= alpha;
  rr(ctx, cx - w / 2, cy - h / 2, w, h, 18); ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = '#dbe5f1'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(cx - w / 2 + 16, cy - h / 2 + 16); ctx.lineTo(cx, cy + h * .08); ctx.lineTo(cx + w / 2 - 16, cy - h / 2 + 16); ctx.stroke();
  ctx.restore();
}

function useCanvas(w, h) {
  const made = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    return { canvas, ctx: canvas.getContext('2d'), texture };
  }, [w, h]);
  useEffect(() => () => made.texture.dispose(), [made]);
  return made;
}

// ---------- board (dark slate screen, redrawn while it animates) ----------
const BW = 1600, BH = 920;
function drawBoard(ctx, scenario, t, L) {
  ctx.clearRect(0, 0, BW, BH);
  ctx.fillStyle = C.slate; ctx.fillRect(0, 0, BW, BH);
  const title = (s) => text(ctx, s, 90, 125, 58, '#d4dce6', { weight: 600 });
  if (scenario === 0) {
    // 01 storyboard: title, one wide empty slot, then NT$48.6M counts up into it.
    text(ctx, L.pipeline, 90, 170, 120, '#d4dce6', { weight: 600 });
    const slot = 1 - win(t, B0.count - .25, B0.count + .2);
    if (slot > 0) {
      ctx.save(); ctx.globalAlpha = slot;
      ctx.fillStyle = '#6b7686'; rr(ctx, 90, 300, 1420, 330, 44); ctx.fill();
      ctx.fillStyle = '#e8edf2'; rr(ctx, 750, 458, 100, 16, 8); ctx.fill();
      ctx.restore();
    }
    const k = win(t, B0.count, B0.landed);
    if (k > 0) {
      const glow = win(t, B0.landed - .1, B0.landed + .25) * (1 - win(t, B0.landed + .5, B0.landed + 1.4));
      ctx.save(); ctx.shadowColor = 'rgba(227,165,96,.85)'; ctx.shadowBlur = 60 * glow;
      text(ctx, `NT$${(48.6 * k).toFixed(1)}M`, 90, 580, 280, C.amber, { weight: 700, alpha: Math.min(1, k * 4) });
      ctx.restore();
    }
  } else if (scenario === 1) {
    title(L.win);
    const deals = [[L.deals[0], 90, C.amber], [L.deals[1], 60, C.blue], [L.deals[2], 40, C.mint]];
    const startSlot = [1, 2, 0], slots = [400, 800, 1200];
    const grow = win(t, 1.8, 3.6), sort = win(t, 3.4, 4.7);
    const pulse = t > 5 ? (Math.sin((t - 5) * 4) * .5 + .5) : 0;
    ctx.strokeStyle = '#56637400'; ctx.fillStyle = '#4b5767'; ctx.fillRect(160, 790, 1280, 6);
    deals.forEach(([name, p, color], i) => {
      const x = mix(slots[startSlot[i]], slots[i], sort);
      const h = mix(70, 560 * p / 100, grow);
      ctx.fillStyle = lerpColor(C.blue, color, grow);
      rr(ctx, x - 115, 790 - h, 230, h, 22); ctx.fill();
      if (i === 0 && pulse) { ctx.save(); ctx.globalAlpha = .25 + pulse * .45; ctx.strokeStyle = '#ffe2bd'; ctx.lineWidth = 8; rr(ctx, x - 125, 780 - h, 250, h + 10, 26); ctx.stroke(); ctx.restore(); }
      if (grow > .02) text(ctx, `${Math.round(p * grow)}%`, x, 760 - h, 64, '#f2f5f8', { weight: 700, align: 'center', alpha: Math.min(1, grow * 2) });
      text(ctx, name, x, 862, 40, '#c3cdd9', { align: 'center' });
    });
  } else if (scenario === 2) {
    title(L.suggest);
    const xs = [400, 800, 1200];
    xs.forEach((x, i) => {
      let a = 1;
      if (i === 1) a = 1 - win(t, 2.5, 2.85);
      else a = mix(1, .38, win(t, 5.2, 5.9));
      envelope(ctx, x, 470, 280, 190, a);
      ctx.save(); ctx.globalAlpha = a * .8; ctx.fillStyle = '#5b6878';
      rr(ctx, x - 110, 620, 220, 16, 8); ctx.fill(); rr(ctx, x - 110, 656, 150, 16, 8); ctx.fill(); ctx.restore();
    });
  } else if (scenario === 3) {
    title(L.invoice);
    const x0 = 120, y0 = 200, cw = 196, ch = 120, gap = 12;
    L.week.forEach((d, i) => text(ctx, d, x0 + i * (cw + gap) + cw / 2, y0 + 10, 30, '#93a3b6', { align: 'center' }));
    const lit = { 8: [C.mint, 2.2], 15: [C.amber, 2.8], 20: [C.mint, 3.4], 27: [C.amber, 4.0] };
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
      const day = r * 7 + c - 1; const x = x0 + c * (cw + gap), y = y0 + 34 + r * (ch + gap);
      const on = lit[day]; const k = on ? win(t, on[1], on[1] + .45) : 0;
      ctx.fillStyle = on ? lerpColor(C.slateCell, on[0], k) : C.slateCell;
      rr(ctx, x, y, cw, ch, 16); ctx.fill();
      if (day >= 1 && day <= 31) text(ctx, String(day), x + 18, y + 42, 30, k > .5 ? '#ffffff' : '#aab6c4', { weight: k > .5 ? 700 : 400 });
      if (on && k > .6) { ctx.save(); ctx.globalAlpha = (k - .6) / .4; ctx.fillStyle = '#ffffffcc'; rr(ctx, x + 18, y + 72, cw - 70, 14, 7); ctx.fill(); ctx.restore(); }
    }
  } else {
    const a = 1 - win(t, 2.35, 2.7), b = win(t, 2.5, 3.0);
    if (a > 0) {
      ctx.save(); ctx.globalAlpha = a;
      text(ctx, L.processing, BW / 2, 420, 68, '#e2e8ef', { weight: 600, align: 'center' });
      ctx.fillStyle = '#4f5b6b'; rr(ctx, 400, 490, 800, 26, 13); ctx.fill();
      ctx.fillStyle = C.blue; rr(ctx, 400, 490, 26 + 774 * win(t, .15, 2.4), 26, 13); ctx.fill();
      ctx.restore();
    }
    if (b > 0) {
      ctx.save(); ctx.globalAlpha = b;
      title(L.reports);
      // bar chart
      ctx.fillStyle = '#4a5666'; rr(ctx, 90, 170, 760, 330, 22); ctx.fill();
      [.45, .62, .5, .78, .66, .9].forEach((h, i) => {
        const hh = 230 * h * win(t, 2.7 + i * .08, 3.5 + i * .08);
        ctx.fillStyle = i === 5 ? C.amber : C.blue; rr(ctx, 140 + i * 115, 470 - hh, 70, hh, 12); ctx.fill();
      });
      // pie chart
      ctx.fillStyle = '#4a5666'; rr(ctx, 890, 170, 620, 330, 22); ctx.fill();
      const sweep = win(t, 2.8, 3.8) * Math.PI * 2; let start = -Math.PI / 2;
      [[.35, C.blue], [.25, C.amber], [.2, C.lavender], [.2, C.mint]].forEach(([f, col]) => {
        const end = Math.min(start + f * Math.PI * 2, -Math.PI / 2 + sweep);
        if (end > start) { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(1200, 335); ctx.arc(1200, 335, 125, start, end); ctx.closePath(); ctx.fill(); }
        start += f * Math.PI * 2;
      });
      // checklist, ticking row by row and scrolling up as it fills
      const ticks = [3.2, 4.0, 4.8];
      const scroll = 40 * (1 - win(t, 3.0, 5.0));
      L.checklist.forEach((s, i) => {
        const y = 580 + i * 100 + scroll; const k = win(t, ticks[i], ticks[i] + .35); const show = win(t, ticks[i] - .5, ticks[i]);
        ctx.save(); ctx.globalAlpha *= mix(.25, 1, show);
        ctx.fillStyle = '#4a5666'; rr(ctx, 90, y - 40, 1420, 82, 18); ctx.fill();
        ctx.fillStyle = k > 0 ? lerpColor('#5b6878', C.mint, k) : '#5b6878'; rr(ctx, 120, y - 22, 46, 46, 12); ctx.fill();
        if (k > .2) check(ctx, 143, y + 1, 28, '#ffffff', 7);
        text(ctx, s, 200, y + 14, 38, k > .5 ? '#f2f5f8' : '#a5b1bf', { weight: k > .5 ? 600 : 400 });
        ctx.restore();
      });
      ctx.restore();
    }
  }
}
function Board({ L }) {
  const clock = useClock();
  const { ctx, texture } = useCanvas(BW, BH);
  const last = useRef('');
  useFrame(() => {
    const key = `${clock.scenario}:${Math.round(clock.t * 30)}:${clock.fonts}`;
    if (key === last.current) return;
    last.current = key; drawBoard(ctx, clock.scenario, clock.t, L); texture.needsUpdate = true;
  });
  return <group position={[0.15, 0, -2.3]}>
    {[-1.3, 1.3].map((x) => <group key={x}>
      <mesh position={[x, .62, 0]} castShadow><cylinderGeometry args={[.045, .05, 1.24, 20]} /><meshStandardMaterial color={C.leg} roughness={.5} metalness={.25} /></mesh>
      <RoundedBox position={[x, .04, .08]} args={[.16, .07, .55]} radius={.03} castShadow><meshStandardMaterial color={C.leg} roughness={.5} /></RoundedBox>
    </group>)}
    <RoundedBox position={[0, 1.88, 0]} args={[2.98, 1.78, .12]} radius={.05} smoothness={4} castShadow receiveShadow><meshStandardMaterial color={C.frame} roughness={.55} metalness={.15} /></RoundedBox>
    <mesh position={[0, 1.88, .064]}><planeGeometry args={[2.76, 2.76 * BH / BW]} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
  </group>;
}

// ---------- in-room cards (rounded white texture planes) ----------
function useCard(w, h, draw, deps) {
  const made = useCanvas(w, h);
  useEffect(() => {
    const { ctx, texture } = made;
    const paint = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.save(); ctx.shadowColor = 'rgba(48,57,69,.18)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 6;
      rr(ctx, 16, 12, w - 32, h - 36, Math.min(40, (h - 36) / 2)); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.restore();
      draw(ctx, w, h); texture.needsUpdate = true;
    };
    paint(); document.fonts?.ready.then(paint);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return made.texture;
}
function Card({ at, size, texture, show }) {
  // Text cards are always flat to the viewer: they copy the camera's rotation.
  const clock = useClock();
  const { camera } = useThree();
  const ref = useRef(), mat = useRef();
  useFrame(() => {
    ref.current.quaternion.copy(camera.quaternion);
    const [o, s] = show(clock.t, clock.scenario);
    ref.current.visible = o > .003;
    mat.current.opacity = Math.min(1, o);
    ref.current.scale.setScalar(Math.max(.001, s));
  });
  return <mesh ref={ref} position={at} renderOrder={5}>
    <planeGeometry args={size} />
    <meshBasicMaterial ref={mat} map={texture} transparent depthWrite={false} depthTest={false} toneMapped={false} />
  </mesh>;
}
const only = (n, fn) => (t, s) => (s === n ? fn(t) : [0, 1]);
const fadeWindow = (a, b, d = .35) => (t) => { const o = win(t, a, a + d) * (1 - win(t, b - d, b)); return [o, mix(.9, 1, win(t, a, a + d))]; };
const popIn = (a) => (t) => [win(t, a, a + .25), pop(t, a)];

function Badge({ at, color, start, size = .16 }) {
  const clock = useClock();
  const ref = useRef();
  const tex = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    check(g, 128, 128, 120, '#ffffff', 26);
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  }, []);
  useFrame(() => { const s = start(clock); ref.current.visible = s > .001; ref.current.scale.setScalar(Math.max(.001, s)); });
  return <group ref={ref} position={at}>
    <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[size, size, .06, 40]} /><meshStandardMaterial color={color} roughness={.45} /></mesh>
    <mesh position={[0, 0, .032]}><planeGeometry args={[size * 1.5, size * 1.5]} /><meshBasicMaterial map={tex} transparent toneMapped={false} /></mesh>
  </group>;
}

// ---------- room furniture ----------
function Box({ at, size, color, radius = .04, ...props }) {
  return <RoundedBox position={at} args={size} radius={Math.min(radius, ...size.map((v) => v * .45))} smoothness={3} castShadow receiveShadow {...props}>
    <meshStandardMaterial color={color} roughness={.85} metalness={0} />
  </RoundedBox>;
}
function Chair({ at, facing }) {
  return <group position={at} rotation={[0, facing, 0]}>
    <Box at={[0, .46, 0]} size={[.46, .08, .44]} color={C.chair} radius={.04} />
    <Box at={[0, .76, -.2]} size={[.46, .52, .07]} color={C.chair} radius={.035} />
    {[[-.18, -.17], [.18, -.17], [-.18, .17], [.18, .17]].map(([x, z]) => <mesh key={`${x}${z}`} position={[x, .22, z]} castShadow><cylinderGeometry args={[.022, .022, .44, 10]} /><meshStandardMaterial color={C.leg} roughness={.5} /></mesh>)}
  </group>;
}
function WallClock() {
  const clock = useClock();
  const minute = useRef(), hour = useRef(); // hands are fixed: the clock is set dressing and does not move
  return <group position={[-3.0, 2.2, .85]}>
    <mesh rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[.36, .36, .07, 48]} /><meshStandardMaterial color="#c9cfd8" roughness={.5} /></mesh>
    <mesh position={[.04, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[.32, .32, .02, 48]} /><meshStandardMaterial color="#fbfbfc" roughness={.6} /></mesh>
    {Array.from({ length: 12 }, (_, i) => <mesh key={i} position={[.055, Math.cos(i * Math.PI / 6) * .26, Math.sin(i * Math.PI / 6) * .26]} rotation={[i * Math.PI / 6, 0, 0]}><boxGeometry args={[.01, i % 3 ? .03 : .055, .012]} /><meshBasicMaterial color="#8a94a3" /></mesh>)}
    <group ref={minute} position={[.065, 0, 0]} rotation={[-.9, 0, 0]}><mesh position={[0, .11, 0]}><boxGeometry args={[.012, .22, .018]} /><meshBasicMaterial color={C.ink} /></mesh></group>
    <group ref={hour} position={[.07, 0, 0]} rotation={[-1.9, 0, 0]}><mesh position={[0, .075, 0]}><boxGeometry args={[.014, .15, .024]} /><meshBasicMaterial color={C.ink} /></mesh></group>
    <mesh position={[.08, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[.022, .022, .02, 16]} /><meshBasicMaterial color={C.ink} /></mesh>
  </group>;
}
function Window() {
  return <group position={[-3.02, 1.75, -1.05]}>
    <Box at={[0, 0, 0]} size={[.08, 1.25, 1.15]} color="#fafbfc" radius={.03} />
    <mesh position={[.045, 0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[.98, 1.08]} /><meshStandardMaterial color="#cfe0f1" roughness={.95} emissive="#dbe9f7" emissiveIntensity={.35} /></mesh>
    <Box at={[.05, 0, 0]} size={[.03, 1.08, .045]} color="#fafbfc" radius={.01} />
    <Box at={[.05, 0, 0]} size={[.03, .045, .98]} color="#fafbfc" radius={.01} />
  </group>;
}
function Plant() {
  const leaves = [[0, .2, 0], [.9, .25, .2], [1.8, .22, -.15], [2.7, .3, .1], [3.6, .2, .25], [4.5, .26, -.1], [5.4, .23, .05]];
  return <group position={[-2.55, 0, 1.75]}>
    <mesh position={[0, .2, 0]} castShadow><cylinderGeometry args={[.2, .16, .4, 32]} /><meshStandardMaterial color="#f6f7f8" roughness={.6} /></mesh>
    <mesh position={[0, .39, 0]}><cylinderGeometry args={[.18, .18, .02, 32]} /><meshStandardMaterial color="#9a8a79" roughness={1} /></mesh>
    {leaves.map(([a, tilt, dz], i) => <group key={i} position={[0, .42, 0]} rotation={[0, a, 0]}>
      <mesh position={[0, .3 + dz * .3, .16]} rotation={[tilt + .25, 0, 0]} scale={[.075, .3, .03]} castShadow><sphereGeometry args={[1, 16, 12]} /><meshStandardMaterial color={i % 2 ? '#86ad92' : '#9cbf9f'} roughness={.8} /></mesh>
    </group>)}
  </group>;
}

// The same agent robot as the HR scenes, standing on a hover pad.
function Robot() {
  const clock = useClock();
  const parts = useMemo(createRobotShell, []);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  const body = useRef(), head = useRef(), arm = useRef(), eyes = useRef([]), ring = useRef();
  useFrame(() => {
    const g = clock.global, t = clock.t, s = clock.scenario;
    const hop = s === 0 && !clock.reduced ? Math.sin(Math.min(1, Math.max(0, (t - B0.hop) / .5)) * Math.PI) * .045 : 0;
    body.current.position.y = .32 + (clock.reduced ? 0 : Math.sin(g * 1.8) * .025) + hop;
    const blinkTime = g % 4.2; const blink = clock.reduced ? 1 : blinkTime < .16 ? Math.max(.08, Math.abs(blinkTime - .08) / .08) : 1;
    eyes.current.forEach((e) => { e.scale.y = blink; });
    if (s === 0 && !clock.reduced) {
      // 01: look at the board, then the pie, nod on each result, then turn back to the viewer.
      const toBoard = swin(t, B0.toBoard), toPie = swin(t, B0.toPie), back = swin(t, B0.toWide);
      const aim = (1 - back);
      const bodyY = mix(mix(.5, 1.0, toBoard), .92, toPie);
      body.current.rotation.y = mix(.5, bodyY, aim);
      head.current.rotation.y = mix(.4, .5, toPie) * toBoard * aim;
      const dip = (r) => { const k = Math.min(1, Math.max(0, (t - r[0]) / (r[1] - r[0]))); return Math.sin(k * Math.PI * 2) ** 2 * .16; };
      head.current.rotation.x = -.12 * toBoard * aim + dip(B0.nod) + dip(B0.nod2);
      const raise = (r) => win(t, r[0], r[0] + .35) * (1 - win(t, r[1] - .45, r[1]));
      const w = Math.max(raise(B0.pointBoard), raise(B0.pointPie));
      arm.current.rotation.z = mix(.18, 2.2 + Math.sin(g * 9) * .2, w);
      arm.current.rotation.x = mix(-.5, 0, w);
    } else {
      // A small wave toward the board when each scenario's result lands.
      const cue = [2.0, 2.6, 2.2, 2.4, 2.9][s];
      const w = win(t, cue, cue + .3) * (1 - win(t, cue + 1.4, cue + 1.8));
      arm.current.rotation.z = mix(.18, 2.2 + Math.sin(g * 9) * .25, w);
      arm.current.rotation.x = mix(-.5, 0, w);
      body.current.rotation.y = mix(.5, .35, w);
      head.current.rotation.set(0, 0, 0);
    }
    if (ring.current) ring.current.material.opacity = .45 + Math.sin(g * 2.4) * .15;
  });
  return <group position={[-1.95, 0, -1.45]}>
    <mesh position={[0, .07, 0]} castShadow receiveShadow><cylinderGeometry args={[.5, .56, .14, 48]} /><meshStandardMaterial color="#e9edf2" roughness={.5} /></mesh>
    <mesh ref={ring} position={[0, .145, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[.36, .46, 48]} /><meshBasicMaterial color="#a9c8ec" transparent opacity={.5} toneMapped={false} /></mesh>
    <group ref={body} position={[0, .32, 0]} rotation={[0, .5, 0]} scale={.6}>
      <group position={[0, .73, 0]}>
        <mesh geometry={parts.torso} castShadow receiveShadow><meshStandardMaterial color="#f1f2f3" roughness={.48} metalness={.12} /></mesh>
        <mesh geometry={parts.insetTorso}><meshStandardMaterial color="#bcc1c7" roughness={.65} metalness={.08} /></mesh>
      </group>
      <group ref={head} position={[0, .77, 0]}>
        <group position={[0, -.04, 0]}>
          <mesh geometry={parts.head} castShadow receiveShadow><meshStandardMaterial color="#f1f2f3" roughness={.48} metalness={.12} /></mesh>
          <mesh geometry={parts.insetHead}><meshStandardMaterial color="#bcc1c7" roughness={.65} metalness={.08} /></mesh>
        </group>
      <RoundedBox position={[0, .2, .335]} args={[.79, .76, .22]} radius={.24} smoothness={6} castShadow><meshPhysicalMaterial color="#101116" roughness={.16} metalness={.2} clearcoat={1} clearcoatRoughness={.08} /></RoundedBox>
      {[-.115, .115].map((x, i) => <mesh key={x} ref={(el) => { eyes.current[i] = el; }} position={[x, .13, .465]} scale={[1, 1, .22]}><capsuleGeometry args={[.056, .135, 6, 16]} /><meshBasicMaterial color="#f7f7fa" /></mesh>)}
      {[-1, 1].map((side) => <group key={side} position={[side * .36, .56, 0]} rotation={[0, 0, side * -.4]}>
        <mesh position={[0, .055, 0]}><cylinderGeometry args={[.14, .15, .1, 32]} /><meshStandardMaterial color="#e5e7e9" roughness={.35} /></mesh>
        <mesh position={[0, .13, 0]}><cylinderGeometry args={[.1, .1, .05, 32]} /><meshStandardMaterial color="#777d84" metalness={.8} roughness={.25} /></mesh>
        <mesh position={[0, .27, 0]} castShadow><cylinderGeometry args={[.13, .13, .24, 32]} /><meshStandardMaterial color="#f0f1f3" roughness={.35} /></mesh>
      </group>)}
      </group>

      {[-.29, .29].map((x) => <RoundedBox key={x} position={[x, .16, .015]} args={[.46, .32, .66]} radius={.13} smoothness={3} castShadow><meshStandardMaterial color="#f1f2f3" roughness={.48} /></RoundedBox>)}
      <RoundedBox position={[0, .41, .36]} args={[.35, .115, .019]} radius={.05} smoothness={3}><meshStandardMaterial color="#9ca3aa" /></RoundedBox>
      <RoundedBox position={[0, .41, .371]} args={[.326, .096, .016]} radius={.045} smoothness={3}><meshStandardMaterial color="#e2e5e8" /></RoundedBox>
      {[-1, 1].map((side) => <mesh key={side} position={[side * .48, .64, 0]} scale={[.11, .115, .13]}><sphereGeometry args={[1, 20, 12]} /><meshStandardMaterial color="#d4dbe3" roughness={.45} metalness={.3} /></mesh>)}
      <group ref={arm} position={[.48, .64, 0]}><mesh position={[.055, -.14, .015]} scale={[.135, .235, .15]} castShadow><sphereGeometry args={[1, 20, 12]} /><meshStandardMaterial color="#eef0f2" roughness={.45} /></mesh></group>
      <group position={[-.48, .64, 0]} rotation={[-.5, 0, -.18]}><mesh position={[-.055, -.14, .015]} scale={[.135, .235, .15]} castShadow><sphereGeometry args={[1, 20, 12]} /><meshStandardMaterial color="#eef0f2" roughness={.45} /></mesh></group>
    </group>
  </group>;
}

function Room() {
  return <group>
    <Box at={[0, -.1, 0]} size={[6.4, .2, 5.4]} color={C.floor} radius={.06} />
    <Box at={[-3.1, 1.55, -.05]} size={[.2, 3.3, 5.3]} color={C.wall} radius={.05} />
    <Box at={[.05, 1.55, -2.62]} size={[6.5, 3.3, .2]} color={C.wall} radius={.05} />
    <Box at={[.4, .012, .75]} size={[3.5, .025, 2.5]} color={C.rug} radius={.012} />
    <Box at={[.4, .79, .75]} size={[2.3, .1, 1.1]} color={C.table} radius={.05} />
    {[[-.6, .35], [1.4, .35], [-.6, 1.15], [1.4, 1.15]].map(([x, z]) => <mesh key={`${x}${z}`} position={[x, .38, z]} castShadow><cylinderGeometry args={[.04, .04, .76, 14]} /><meshStandardMaterial color={C.leg} roughness={.5} /></mesh>)}
    <Chair at={[-.15, 0, -.05]} facing={0} /><Chair at={[.95, 0, -.05]} facing={0} />
    <Chair at={[-.15, 0, 1.6]} facing={Math.PI} /><Chair at={[.95, 0, 1.6]} facing={Math.PI} />
    <WallClock /><Window /><Plant /><Robot />
  </group>;
}

// ---------- scenario props ----------
const RIGHT = [2.42, 1.72, -2.47]; // the open stretch of back wall right of the board

function Pie() {
  // Hidden until the camera has focused on the board; then the slices sweep in one after another.
  const clock = useClock();
  const parts = useRef([]); const group = useRef(); const done = useRef([]);
  const slices = [[.35, C.blue], [.25, C.amber], [.2, C.lavender], [.2, C.mint]];
  let start = 0;
  const defs = slices.map(([f, color]) => { const d = { start, len: f * Math.PI * 2, color }; start += d.len; return d; });
  useEffect(() => () => parts.current.forEach((m) => m?.geometry.dispose()), []);
  useFrame(() => {
    const { t, scenario } = clock;
    const on = scenario === 0 && t >= B0.pie;
    group.current.visible = on;
    if (!on) return;
    group.current.scale.setScalar(mix(.7, 1, win(t, B0.pie, B0.pie + .6)));
    parts.current.forEach((m, i) => {
      const k = win(t, B0.pie + i * .22, B0.pie + .5 + i * .22); const d = defs[i]; const mid = d.start + d.len / 2;
      m.visible = k > .004;
      if (done.current[i] !== k) {
        m.geometry.dispose();
        m.geometry = new THREE.CylinderGeometry(.5, .5, .12, 48, 1, false, d.start, Math.max(.001, d.len * k));
        done.current[i] = k;
      }
      m.position.set(Math.sin(mid) * .06 * k, -Math.cos(mid) * .06 * k, .06 * k);
    });
  });
  return <group ref={group} position={[RIGHT[0], RIGHT[1] + .15, RIGHT[2] + .1]} visible={false}>
    {defs.map((d, i) => <mesh key={i} ref={(el) => { parts.current[i] = el; }} rotation={[Math.PI / 2, 0, 0]} castShadow>
      <cylinderGeometry args={[.5, .5, .12, 48, 1, false, d.start, .001]} />
      <meshStandardMaterial color={d.color} roughness={.7} />
    </mesh>)}
  </group>;
}

const ENV_FROM = new THREE.Vector3(.15, 1.95, -2.2), ENV_TO = new THREE.Vector3(1.75, 1.5, -0.9);
const ENV_CURVE = new THREE.QuadraticBezierCurve3(ENV_FROM, new THREE.Vector3(-0.35, 3.0, -1.25), ENV_TO);
function FlyingEnvelope() {
  const clock = useClock();
  const ref = useRef(), trail = useRef(), trailMat = useRef();
  const tube = useMemo(() => new THREE.TubeGeometry(ENV_CURVE, 90, .024, 10, false), []);
  const face = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 348; const g = c.getContext('2d');
    envelope(g, 256, 174, 500, 336); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  }, []);
  useEffect(() => () => tube.dispose(), [tube]);
  useFrame(() => {
    const { t, scenario } = clock;
    const on = scenario === 2 && t >= 2.5;
    ref.current.visible = on; trail.current.visible = on && t < 6.2;
    if (!on) return;
    const k = win(t, 2.6, 4.9);
    ref.current.position.copy(ENV_CURVE.getPoint(k));
    ref.current.position.y += t > 5 ? Math.sin((t - 5) * 2.4) * .02 : 0;
    ref.current.rotation.set(0, mix(0, -.35, k), Math.sin(k * Math.PI) * -.25);
    ref.current.scale.setScalar(mix(.55, 1, win(t, 2.5, 3.2)));
    tube.setDrawRange(0, Math.floor(tube.index.count * k / 6) * 6);
    trailMat.current.opacity = .9 * (1 - win(t, 5.4, 6.2));
  });
  return <>
    <mesh ref={trail} geometry={tube}><meshBasicMaterial ref={trailMat} color={C.amber} transparent toneMapped={false} /></mesh>
    <group ref={ref}>
      <RoundedBox args={[.62, .42, .05]} radius={.03} smoothness={3} castShadow><meshStandardMaterial color={C.blue} roughness={.6} /></RoundedBox>
      <mesh position={[0, 0, .027]}><planeGeometry args={[.62, .42]} /><meshBasicMaterial map={face} transparent toneMapped={false} /></mesh>
      <Badge at={[.3, .2, .06]} color={C.mint} size={.12} start={(c) => (c.scenario === 2 ? pop(c.t, 5.3) : 0)} />
    </group>
  </>;
}

function Cursor() {
  const clock = useClock();
  const ref = useRef(), ripple = useRef();
  const shape = useMemo(() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0, -.2); s.lineTo(.05, -.15); s.lineTo(.09, -.24); s.lineTo(.12, -.225); s.lineTo(.08, -.14); s.lineTo(.145, -.14); s.closePath(); return s; }, []);
  useFrame(() => {
    const { t, scenario } = clock;
    const on = scenario === 2 && t > .4 && t < 2.7;
    ref.current.visible = on; if (!on) return;
    const k = win(t, .5, 1.7);
    const lx = mix(.8, .29, k), ly = mix(-.8, -.3, k); // dialog-local offset
    const p = [RIGHT[0] + lx * Math.cos(.24), RIGHT[1] + ly, RIGHT[2] + .24 + lx * Math.sin(.24) + .03];
    ref.current.position.set(...p); ref.current.rotation.y = -.24;
    const click = t > 1.85 && t < 2.1 ? .82 : 1;
    ref.current.scale.setScalar(click);
    const r = win(t, 1.85, 2.4); ripple.current.visible = t > 1.85 && t < 2.45;
    ripple.current.scale.setScalar(.4 + r * 1.4); ripple.current.material.opacity = .8 * (1 - r);
  });
  return <group ref={ref}>
    <mesh><extrudeGeometry args={[shape, { depth: .015, bevelEnabled: false }]} /><meshBasicMaterial color={C.ink} /></mesh>
    <mesh position={[0, 0, -.004]} scale={1.18}><shapeGeometry args={[shape]} /><meshBasicMaterial color="#ffffff" /></mesh>
    <mesh ref={ripple} position={[0, 0, -.01]}><ringGeometry args={[.06, .085, 40]} /><meshBasicMaterial color={C.mint} transparent toneMapped={false} /></mesh>
  </group>;
}

function Doc({ at, kind, scenario, appear, lightUp }) {
  // A white rounded document with a printed face: invoice ($) or chart report.
  const clock = useClock();
  const ref = useRef(), glow = useRef();
  const face = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 640; const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 640);
    if (kind === 'invoice') {
      g.fillStyle = C.mint; g.beginPath(); g.arc(256, 190, 110, 0, Math.PI * 2); g.fill();
      text(g, '$', 256, 250, 170, '#ffffff', { weight: 700, align: 'center' });
    } else {
      g.fillStyle = '#eef1f5'; rr(g, 50, 60, 412, 230, 24); g.fill();
      [.5, .75, .6, .9].forEach((h, i) => { g.fillStyle = i === 3 ? C.amber : C.blue; rr(g, 90 + i * 90, 260 - 170 * h, 56, 170 * h, 10); g.fill(); });
      let a = -Math.PI / 2; [[.4, C.blue], [.25, C.amber], [.35, C.mint]].forEach(([f, col]) => { g.fillStyle = col; g.beginPath(); g.moveTo(150, 420); g.arc(150, 420, 80, a, a + f * Math.PI * 2); g.closePath(); g.fill(); a += f * Math.PI * 2; });
    }
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; return tx;
  }, [kind]);
  const halo = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const grd = g.createRadialGradient(128, 128, 20, 128, 128, 128); grd.addColorStop(0, 'rgba(143,207,174,.9)'); grd.addColorStop(.55, 'rgba(143,207,174,.45)'); grd.addColorStop(1, 'rgba(143,207,174,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  }, []);
  const lines = kind === 'invoice' ? [[0, -.12, .5], [-.05, -.24, .4], [0, -.36, .5]] : [[.13, -.03, .26], [.13, -.11, .26], [.1, -.19, .2]];
  useFrame(() => {
    const on = clock.scenario === scenario; ref.current.visible = on; if (!on) return;
    const s = appear(clock.t); ref.current.scale.setScalar(Math.max(.001, s));
    const l = lightUp ? lightUp(clock.t) : 0;
    glow.current.material.opacity = l * .8; glow.current.scale.setScalar(1 + l * .08);
  });
  return <group ref={ref} position={at}>
    <mesh ref={glow} position={[0, 0, -.03]}><planeGeometry args={[1.5, 1.7]} /><meshBasicMaterial map={halo} transparent opacity={0} depthWrite={false} toneMapped={false} /></mesh>
    <RoundedBox args={[.78, .98, .08]} radius={.06} smoothness={4} castShadow><meshStandardMaterial color="#fafbfc" roughness={.55} /></RoundedBox>
    <mesh position={[0, 0, .041]}><planeGeometry args={[.68, .85]} /><meshBasicMaterial map={face} toneMapped={false} /></mesh>
    {lines.map(([x, y, w], i) => <RoundedBox key={i} position={[x, y, .055]} args={[w, .045, .03]} radius={.015} smoothness={2}><meshStandardMaterial color="#c9d1db" roughness={.6} /></RoundedBox>)}
  </group>;
}

function Magnifier() {
  const clock = useClock();
  const ref = useRef();
  useFrame(() => {
    const { t, scenario } = clock; const on = scenario === 4 && t > 5.4; ref.current.visible = on; if (!on) return;
    const k = win(t, 5.5, 6.6);
    ref.current.position.set(mix(RIGHT[0] + .9, RIGHT[0] - .08, k), mix(RIGHT[1] - .9, RIGHT[1] + .12, k) + (t > 6.6 ? Math.sin((t - 6.6) * 3) * .015 : 0), RIGHT[2] + .32);
    ref.current.rotation.z = mix(-.9, -.55, k);
    ref.current.scale.setScalar(mix(.6, 1, k));
  });
  return <group ref={ref}>
    <mesh castShadow><torusGeometry args={[.2, .035, 16, 48]} /><meshStandardMaterial color="#5c6878" roughness={.35} metalness={.4} /></mesh>
    <mesh><circleGeometry args={[.19, 40]} /><meshPhysicalMaterial color="#dcebfa" transparent opacity={.35} roughness={.05} /></mesh>
    <mesh position={[0, -.36, 0]} castShadow><cylinderGeometry args={[.035, .04, .32, 16]} /><meshStandardMaterial color="#5c6878" roughness={.4} metalness={.3} /></mesh>
  </group>;
}

function ScenarioProps({ L }) {
  const legend = useCard(640, 440, (g, w) => {
    const sw = [C.blue, C.amber, C.lavender, C.mint];
    const size = L === TEXT.en ? 42 : 52;
    L.legend.forEach(([label, value], i) => {
      const y = 98 + i * 90;
      g.fillStyle = sw[i]; rr(g, 58, y - 42, 48, 48, 12); g.fill();
      text(g, label, 128, y, size, C.ink, { weight: 500 });
      text(g, String(value), w - 62, y, 56, C.ink, { weight: 700, align: 'right' });
    });
  }, [L]);
  const best = useCard(700, 760, (g, w) => {
    text(g, L.best, w / 2, 170, 54, C.muted, { align: 'center' });
    fit(g, L.deals[0], w, 622, 84, C.ink, 700);
    text(g, '90%', w / 2, 600, 210, C.amber, { weight: 800, align: 'center' });
  }, [L]);
  const dialog = useCard(900, 640, (g, w) => {
    text(g, L.dialogTitle, 70, 140, 56, C.ink, { weight: 700 });
    text(g, L.dialogBody, 70, 260, L === TEXT.en ? 36 : 44, C.muted);
    g.fillStyle = '#eef1f5'; rr(g, 70, 400, 330, 120, 30); g.fill();
    text(g, L.skip, 235, 478, 44, C.muted, { align: 'center' });
    g.fillStyle = C.mint; rr(g, 460, 400, 370, 120, 30); g.fill();
    text(g, L.confirm, 645, 478, 46, '#ffffff', { weight: 700, align: 'center' });
  }, [L]);
  const applied = useCard(900, 220, (g, w, h) => fit(g, L.applied, w, h, 70, C.ink, 700), [L]);
  const paid = useCard(1000, 180, (g, w, h) => fit(g, L.paid, w, h, 60, C.ink), [L]);
  const issued = useCard(1000, 180, (g, w, h) => fit(g, L.issued, w, h, 60, C.ink), [L]);
  const z = RIGHT[2] + .24, face = [0, -.24, 0];
  return <>
    <Pie />
    <Card texture={legend} at={[RIGHT[0] + .05, .66, RIGHT[2] + .35]} size={[1.7, 1.7 * 440 / 640]} show={only(0, popIn(B0.legend))} />
    <Card texture={best} at={[RIGHT[0], RIGHT[1], z]} size={[1.15, 1.15 * 760 / 700]} show={only(1, (t) => { const [o, s] = popIn(3.3)(t); return [o, s * (1 + (t > 5 ? Math.sin((t - 5) * 4) * .025 : 0))]; })} />
    <Card texture={dialog} at={[RIGHT[0], RIGHT[1] - .1, z]} size={[1.32, 1.32 * 640 / 900]} show={only(2, (t) => [win(t, 0, .3) * (1 - win(t, 2.4, 2.8)), mix(.9, 1, win(t, 0, .35)) * (t > 1.85 && t < 2.1 ? .985 : 1)])} />
    <Card texture={applied} at={[RIGHT[0] - .02, RIGHT[1] - .1, z]} size={[1.32, 1.32 * 220 / 900]} show={only(2, popIn(5.6))} />
    <Cursor />
    <FlyingEnvelope />
    <Doc at={[RIGHT[0], RIGHT[1] - .02, RIGHT[2] + .1]} kind="invoice" scenario={3} appear={(t) => mix(.8, 1, win(t, 0, .4)) * (1 + win(t, 2.0, 2.4) * (1 - win(t, 2.6, 3.2)) * .06)} lightUp={(t) => win(t, 2.0, 2.6)} />
    <Badge at={[RIGHT[0] + .33, RIGHT[1] + .43, RIGHT[2] + .2]} color={C.amber} start={(c) => (c.scenario === 3 ? pop(c.t, 5.4) : 0)} />
    <Card texture={paid} at={[-.62, .96, -1.85]} size={[1.48, 1.48 * 180 / 1000]} show={only(3, popIn(3.0))} />
    <Card texture={issued} at={[.98, .96, -1.85]} size={[1.48, 1.48 * 180 / 1000]} show={only(3, popIn(5.0))} />
    <Doc at={[RIGHT[0], RIGHT[1] - .02, RIGHT[2] + .1]} kind="report" scenario={4} appear={(t) => pop(t, 2.5)} />
    <Badge at={[RIGHT[0] + .33, RIGHT[1] + .43, RIGHT[2] + .2]} color={C.mint} start={(c) => (c.scenario === 4 ? pop(c.t, 6.6) : 0)} />
    <Magnifier />
  </>;
}

// ---------- clock + camera ----------
function Rig({ kind, reduced, onReadyChange }) {
  const clock = useClock();
  const { camera, size } = useThree();
  const scenarioTime = useScenarioTime();
  const scenario = Math.max(0, VISUALS.indexOf(kind));
  const sync = useRef({ base: 0, at: 0, last: -1 });
  const from = useRef(null);
  const target = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => { onReadyChange?.(true); return () => onReadyChange?.(false); }, [onReadyChange]);
  useEffect(() => { document.fonts?.ready.then(() => { clock.fonts += 1; }); }, [clock]);
  useFrame(({ clock: c }) => {
    const now = c.elapsedTime;
    clock.global = typeof window.__opCaptureGlobal === 'number' ? window.__opCaptureGlobal : now; clock.reduced = reduced;
    const duration = salesScenarioDurations[scenario];
    if (scenario !== clock.scenario) {
      // Start the glide from wherever the camera is now.
      from.current = clock.scenario < 0 ? null : { p: camera.position.clone(), t: target.clone() };
      clock.scenario = scenario; sync.current.last = -1;
    }
    let t;
    if (reduced) t = duration - .05;
    else if (typeof window.__opCaptureTime === 'number') t = window.__opCaptureTime;
    else {
      if (scenarioTime.time !== sync.current.last) { sync.current = { base: scenarioTime.time, at: now, last: scenarioTime.time }; }
      t = sync.current.base + Math.min(.15, now - sync.current.at);
    }
    clock.t = Math.min(duration, t);
    let shot = SHOTS[scenario], p;
    if (scenario === 0) {
      // 01: wide, ease in on the board while the number lands, ease back out for the legend.
      const s1 = reduced ? 0 : swin(clock.t, B0.toBoard), s2 = reduced ? 0 : swin(clock.t, B0.toPie), s3 = reduced ? 0 : swin(clock.t, B0.toWide);
      const path = (W, B, Pz) => W.map((v, i) => mix(mix(mix(v, B[i], s1), Pz[i], s2), v, s3));
      shot = { p: path(SHOTS[0].p, ZOOM0.p, ZOOM_PIE.p), t: path(SHOTS[0].t, ZOOM0.t, ZOOM_PIE.t) };
      p = shot.p;
    } else {
      const push = reduced ? 0 : .045 * win(clock.t, 0, duration);
      const sway = reduced ? 0 : Math.sin(clock.t / duration * Math.PI) * .12;
      p = shot.p.map((v, i) => v + (shot.t[i] - v) * push + (i === 0 ? sway : 0));
    }
    const k = reduced || !from.current ? 1 : win(clock.t, 0, MOVE);
    if (k < 1) {
      camera.position.set(...p.map((v, i) => mix(from.current.p.getComponent(i), v, k)));
      target.set(...shot.t.map((v, i) => mix(from.current.t.getComponent(i), v, k)));
    } else { camera.position.set(...p); target.set(...shot.t); }
    camera.lookAt(target);
    const mobile = size.width <= 650, aspect = size.width / size.height;
    camera.zoom = mobile ? (aspect / 1.22) * Math.min(.9, Math.max(.55, (size.height - 420) / 430)) : .92 * Math.min(1, aspect / 1.6);
    camera.setViewOffset(size.width, size.height, -size.width * (mobile ? 0 : .22), -size.height * (mobile ? .27 : 0), size.width, size.height);
    camera.updateProjectionMatrix();
  }, -1);
  return null;
}

function World({ kind, reduced, lang, onReadyChange }) {
  const clock = useMemo(() => ({ t: 0, scenario: -1, global: 0, fonts: 0, reduced }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const L = TEXT[lang] || TEXT.zh;
  return <Clock.Provider value={clock}>
    <Rig kind={kind} reduced={reduced} onReadyChange={onReadyChange} />
    <color attach="background" args={[C.bg]} />
    {/* Same light rig as the HR Pack scenes (OfficeScene.jsx Lights): soft key from upper front-left, cool fill from the right. */}
    <ambientLight intensity={.65} />
    <hemisphereLight args={['#e9eff8', '#a7aab3', 1]} />
    <directionalLight position={[-3, 9, 6]} intensity={2.4} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-12} shadow-camera-right={12} shadow-camera-top={12} shadow-camera-bottom={-12} shadow-normalBias={.03} />
    <directionalLight position={[8, 4, -6]} color="#d5e3fa" intensity={1.4} />
    <Room />
    <Board L={L} />
    <ScenarioProps L={L} />
    {/* Ground is the page colour exactly (unlit, no tone mapping) so the canvas has no seam; a transparent plane catches the room's soft shadow. */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.21, 0]}>
      <planeGeometry args={[200, 200]} /><meshBasicMaterial color={C.bg} toneMapped={false} />
    </mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.205, 0]} receiveShadow>
      <planeGeometry args={[200, 200]} /><shadowMaterial transparent opacity={.12} />
    </mesh>
  </Clock.Provider>;
}

export default function SalesScene({ kind, reduced, lang = 'zh', onReadyChange }) {
  return <Canvas shadows dpr={[1, 2]} camera={{ position: SHOTS[0].p, fov: 30 }} gl={{ antialias: true, preserveDrawingBuffer: false }}>
    <World kind={kind} reduced={reduced} lang={lang} onReadyChange={onReadyChange} />
  </Canvas>;
}
