// Copyright (c) 2026 Matthew Thornley
// SPDX-License-Identifier: MIT

// Top-down animation player for passing patterns. Data comes from animation.yml via hooks/pattern_meta.py.
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SHOULDER = 55;
  const ELBOW_FORWARD = 15;
  const FOREARM = 40;
  const ARM_LIFT_DEG = 45;
  // Elbow distance from the body's centre line, forearm angle inward from straight ahead,
  // and how far the held club's head is tilted up from level (seen from above, an upright club looks short).
  const PASS_ARM = { elbow: 40, angle: 0, tilt: 15 };
  const SELF_ARM = { elbow: 55, angle: 45, tilt: 70 };
  // Each hand catches a moment after it throws; passes are caught just outside the shoulder.
  const CATCH_ARM = { elbow: 62, angle: -15, tilt: 60 };
  const SELF_CATCH_ARM = { elbow: 58, angle: -5, tilt: 70 };
  const CATCH_DELAY = 0.3;
  const WIND_UP_BEATS = 0.6;
  // How long before and after a pass its aiming arrow is shown, in beats.
  const AIM_WINDOW = 0.45;
  // A club thrown on one beat is caught on the next, so each juggler has 1 club in the air and 1 in each hand.
  const FLIGHT_BEATS = 1;
  const CLUB_SCALE = 0.75;
  const HELD_OFFSET = 30 * CLUB_SCALE;
  const BEAT_DURATION_MS = 600;
  const SPEEDS = [0.25, 0.5, 1, 2, 3];
  const EPS = 1e-6;
  // Still diagrams: path sampling step (beats) and the smallest turn (degrees) worth drawing.
  const STILL_STEP = 0.05;
  const BODY_RADIUS = 34;
  const LIMB_WIDTH = 12;
  const MAX_HAND_RADIUS = 12;
  // Clear space needed between the figure and the ghost for the movement arrow to be readable.
  const MIN_GAP = 25;
  const MIN_TURN = 30;
  const TURN_RADIUS = 80;

  function svg(name, attrs, parent) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    if (parent) parent.appendChild(node);
    return node;
  }

  function mod(a, n) {
    return ((a % n) + n) % n;
  }

  function flightDuration(data) {
    return data.flight_beats === 2 ? 2 : FLIGHT_BEATS;
  }

  function mirror(pose, kind, width, height) {
    const [x, y, facing] = pose;
    if (kind === "top_bottom") return [x, height - y, mod(180 - facing, 360)];
    if (kind === "left_right") return [width - x, y, mod(-facing, 360)];
    return pose;
  }

  function buildTimeline(data) {
    return assemble(data, data.improvise ? planImprovisation(data) : planCycle(data));
  }

  // Fixed patterns: iteration 1 by role, then roles and mirroring change the same way every iteration.
  function planCycle(data) {
    const count = data.count;
    const roles = Object.keys(data.start_roles);
    const next = data.next_iteration || {};
    const flip = next.mirror || "none";
    const roleSource = next.roles || {};

    // Run iterations until roles, mirroring and the throwing hand are all back where they started.
    const iterations = [];
    let assign = { ...data.start_roles };
    for (let i = 1; i <= 100; i++) {
      const mirrored = flip !== "none" && i % 2 === 0;
      iterations.push({ assign, slots: assign, keyframes: data.keyframes, flips: mirrored ? [flip] : [] });
      const following = {};
      for (const role of roles) following[role] = assign[roleSource[role] || role];
      assign = following;
      const rolesRepeat = roles.every((r) => assign[r] === data.start_roles[r]);
      if (rolesRepeat && (flip === "none" || i % 2 === 0) && (i * count) % 2 === 0) break;
    }
    return iterations;
  }

  function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Improvised patterns: each iteration the runner picks one of the moves allowed from where they are.
  // Keyframes are by position slot; the run uses every move at least once, then takes the shortest way back
  // to the start, so it loops.
  function planImprovisation(data) {
    const imp = data.improvise;
    const flightBeats = flightDuration(data);
    const random = seededRandom(data.seed ?? Math.floor(Math.random() * 2 ** 32));
    const start = { slots: imp.start_slots, style: imp.start_style, tb: false, lr: false, odd: false, last: null };
    const core = (s) => JSON.stringify([s.style, s.tb, s.lr, s.odd, Object.keys(s.slots).sort().map((k) => s.slots[k])]);
    const key = (s) => `${core(s)}${s.last}`;
    const byBeat = [...data.passes].sort((a, b) => a.beat - b.beat);
    const pair = (s, style, pass) => pass.between.map((role) => s.slots[imp.styles[style][role]]).join(">");

    // Which side of the feeder each move's runner is led to on each leading pass, in the keyframes' own frame:
    // 1 = the feeder's right, -1 = their left, as the feeder faces down the pattern. A runner moving sideways
    // is led the way they move; one going straight up or down the pattern is led on the side they are on.
    const leads = data.passes.filter((p) => p.lead);
    const slotAt = (m, slot, beat) => {
      const keys = m.keyframes.filter((kf) => kf[slot]);
      const k = keys.findIndex((kf) => kf.beat > beat);
      if (k <= 0) return keys[k === 0 ? 0 : keys.length - 1][slot];
      const [a, b] = [keys[k - 1], keys[k]];
      const u = (beat - a.beat) / (b.beat - a.beat);
      return [0, 1].map((i) => a[slot][i] + (b[slot][i] - a[slot][i]) * u);
    };
    const sideways = new Map(imp.moves.map((m) => [m, leads.map((p) => {
      const [feeder, runner] = p.between.map((role) => imp.styles[m.style][role]);
      const f = slotAt(m, feeder, p.beat);
      const r = slotAt(m, runner, p.beat);
      const caught = slotAt(m, runner, p.beat + flightBeats + CATCH_DELAY);
      const right = f[1] > data.height / 2 ? 1 : -1;
      const v = [caught[0] - r[0], caught[1] - r[1]];
      const across = Math.abs(v[0]) >= 0.25 * Math.hypot(...v) ? v[0] : r[0] - f[0];
      return Math.abs(across) < EPS ? 0 : Math.sign(across * right);
    })]));
    // A lead must be "nice": the runner moves toward the side of the feeder's throwing hand, so the pass goes
    // away from their body. A mirrored frame reverses the sideways direction.
    const nice = (s, m) => leads.every((p, k) => {
      const dir = sideways.get(m)[k] * (s.tb !== s.lr ? -1 : 1);
      const rightHand = !s.odd === ((p.beat - 1) % 2 === 0);
      return dir === 0 || dir === (rightHand ? 1 : -1);
    });
    // The feeder never passes to the same juggler twice in a row, even across iterations.
    const allowed = (s, m) => pair(s, m.style, byBeat[0]) !== s.last && nice(s, m);
    // A turn is a switch when the runner was turning the other way; its path doesn't make it a different move.
    const kindOf = (s, m) => (m.switch_label && s.style !== m.style ? m.switch_label : m.label);
    const labelOf = (s, m) => (m.path ? `${kindOf(s, m)} (${m.path})` : kindOf(s, m));
    const options = (s) => imp.moves.filter((m) => allowed(s, m));
    const apply = (s, m) => {
      const slots = {};
      for (const [slot, from] of Object.entries(m.then.slots)) slots[slot] = s.slots[from];
      return {
        slots,
        style: m.ends || m.style,
        tb: s.tb !== ["top_bottom", "both"].includes(m.then.mirror),
        lr: s.lr !== ["left_right", "both"].includes(m.then.mirror),
        odd: s.odd !== (data.count % 2 === 1),
        last: pair(s, m.style, byBeat[byBeat.length - 1]),
      };
    };

    // Every state reachable from the start, so the runner never picks a move the loop can't come back from.
    const graph = new Map([[key(start), { state: start, edges: [] }]]);
    for (const todo = [start]; todo.length; ) {
      const s = todo.pop();
      for (const m of options(s)) {
        const n = apply(s, m);
        if (!graph.has(key(n))) {
          graph.set(key(n), { state: n, edges: [] });
          todo.push(n);
        }
        graph.get(key(s)).edges.push(key(n));
      }
    }
    // The loop closes at a state like the start, after whose last pass the first move is still allowed.
    const closes = (first) => (s) =>
      s.last !== null && core(s) === core(start) && s.last !== pair(start, first.style, byBeat[0]);
    const canClose = (isGoal) => {
      const good = new Set([...graph.keys()].filter((k) => isGoal(graph.get(k).state)));
      for (let grew = true; grew; ) {
        grew = false;
        for (const [k, node] of graph) {
          if (!good.has(k) && node.edges.some((e) => good.has(e))) {
            good.add(k);
            grew = true;
          }
        }
      }
      return good;
    };
    const firsts = options(start)
      .map((m) => ({ m, isGoal: closes(m) }))
      .map((f) => ({ ...f, good: canClose(f.isGoal) }))
      .filter((f) => f.good.has(key(apply(start, f.m))));
    const { m: first, isGoal, good } = firsts[Math.floor(random() * firsts.length)];

    const shuffled = (list) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    const usable = (s) => shuffled(options(s).filter((m) => good.has(key(apply(s, m)))));
    // Shortest run of moves to a state where `done` holds (tried in random order for variety); null if none.
    const shortest = (s, done) => {
      const came = new Map([[key(s), null]]);
      const queue = [s];
      for (let i = 0; i < queue.length; i++) {
        const x = queue[i];
        if (done(x)) {
          const path = [];
          for (let step = came.get(key(x)); step; step = came.get(key(step.prev))) path.unshift(step.move);
          return path;
        }
        for (const m of usable(x)) {
          const n = apply(x, m);
          if (came.has(key(n))) continue;
          came.set(key(n), { prev: x, move: m });
          queue.push(n);
        }
      }
      return null;
    };

    const steps = [];
    let state = start;
    const take = (move) => {
      steps.push({ state, move });
      unused.delete(kindOf(state, move));
      state = apply(state, move);
    };
    const unused = new Set(imp.moves.flatMap((m) => [m.label, m.switch_label].filter(Boolean)));
    take(first);
    // Head for the nearest state where a move not yet used is allowed, then use it.
    while (unused.size) {
      const path = shortest(state, (x) => usable(x).some((m) => unused.has(kindOf(x, m))));
      if (!path) break;
      path.forEach(take);
      take(usable(state).find((m) => unused.has(kindOf(state, m))));
    }
    shortest(state, isGoal).forEach(take);

    return steps.map(({ state: s, move }) => ({
      assign: Object.fromEntries(Object.entries(imp.styles[move.style]).map(([role, slot]) => [role, s.slots[slot]])),
      slots: s.slots,
      keyframes: move.keyframes,
      flips: [s.tb && "top_bottom", s.lr && "left_right"].filter(Boolean),
      label: labelOf(s, move),
    }));
  }

  // iterations: { assign: role -> juggler, slots: keyframe key -> juggler, keyframes, flips } in order.
  function assemble(data, iterations) {
    const count = data.count;
    const flightBeats = flightDuration(data);
    const length = iterations.length * count;

    const tracks = {};
    for (const juggler of data.jugglers) tracks[juggler.name] = [];
    iterations.forEach((it, i) => {
      for (const kf of it.keyframes) {
        for (const [slot, name] of Object.entries(it.slots)) {
          if (!kf[slot]) continue;
          const pose = it.flips.reduce((p, f) => mirror(p, f, data.width, data.height), kf[slot]);
          tracks[name].push({ t: i * count + kf.beat - 1, pose });
        }
      }
    });
    for (const track of Object.values(tracks)) {
      track.sort((a, b) => a.t - b.t);
      const first = track[0];
      const last = track[track.length - 1];
      track.push({ t: first.t + length, pose: first.pose });
      track.unshift({ t: last.t - length, pose: last.pose });
    }

    const passes = [];
    iterations.forEach((it, i) => {
      for (const p of data.passes) {
        passes.push({
          t: i * count + p.beat - 1,
          roles: p.between,
          jugglers: p.between.map((role) => it.assign[role]),
          lead: Boolean(p.lead),
        });
      }
    });

    // A juggler stays put from when a pass is thrown to them until they catch it,
    // except on a leading pass, where the receiver keeps moving and the pass goes to where they will be.
    const holds = {};
    for (const name of Object.keys(tracks)) {
      // The receiver of a leading pass doesn't wait, but is still where the keyframes say when it is thrown.
      const times = passes
        .filter((p) => p.jugglers.includes(name))
        .map((p) => ({ t: p.t, wait: p.lead && p.jugglers[1] === name ? 0 : flightBeats }));
      if (!times.length) continue;
      const unrolled = [-length, 0, length]
        .flatMap((o) => times.map((x) => ({ t: x.t + o, wait: x.wait })))
        .sort((a, b) => a.t - b.t);
      const list = [];
      for (const p of unrolled) {
        const last = list[list.length - 1];
        if (last && p.t <= last.end) {
          last.end = Math.max(last.end, p.t + p.wait);
          last.lastPass = p.t;
        } else {
          list.push({ start: p.t, end: p.t + p.wait, lastPass: p.t });
        }
      }
      holds[name] = list;
    }

    return { iterations, tracks, passes, holds, length, count };
  }

  // Maps real time to time on the keyframe track: frozen while waiting for a catch, faster afterwards.
  function motionTime(list, t) {
    if (!list) return t;
    for (let j = 0; j < list.length - 1; j++) {
      const h = list[j];
      const next = list[j + 1];
      if (t < h.start || t >= next.start) continue;
      // Between back-to-back passes the keyframes still apply, so turns toward the next partner happen.
      if (t <= h.lastPass) return t;
      if (t <= h.end) return h.lastPass;
      return h.lastPass + ((t - h.end) * (next.start - h.lastPass)) / (next.start - h.end);
    }
    return t;
  }

  function poseAt(track, t) {
    let i = 1;
    while (i < track.length - 1 && track[i].t <= t) i++;
    const a = track[i - 1];
    const b = track[i];
    const u = (t - a.t) / (b.t - a.t);
    const turn = mod(b.pose[2] - a.pose[2] + 180, 360) - 180;
    return [
      a.pose[0] + (b.pose[0] - a.pose[0]) * u,
      a.pose[1] + (b.pose[1] - a.pose[1]) * u,
      a.pose[2] + turn * u,
    ];
  }

  // 0 = forearm level, 1 = fully raised. The right hand throws on even beats, the left on odd beats.
  function liftAt(t, side) {
    return (1 + side * Math.cos(Math.PI * t)) / 2;
  }

  function toLocal(pose, point) {
    const r = (pose[2] * Math.PI) / 180;
    const dx = point[0] - pose[0];
    const dy = point[1] - pose[1];
    return [dx * Math.cos(r) + dy * Math.sin(r), -dx * Math.sin(r) + dy * Math.cos(r)];
  }

  function toWorld(pose, local) {
    const r = (pose[2] * Math.PI) / 180;
    return [
      pose[0] + local[0] * Math.cos(r) - local[1] * Math.sin(r),
      pose[1] + local[0] * Math.sin(r) + local[1] * Math.cos(r),
    ];
  }

  function turnBetween(a, b, u) {
    return a + (mod(b - a + 180, 360) - 180) * u;
  }

  function segmentDistance(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const u = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
  }

  // Club cross-sections as [position along axis, radius, is knob]; the head is at negative positions.
  const CLUB_SECTIONS = [
    [-49, 8], [-46, 11.5], [-42, 13.5], [-37, 14.7], [-31, 15], [-25, 14.8], [-19, 13.8], [-13, 12],
    [-7, 9.8], [-1, 7.5], [5, 5.5], [11, 4.2], [17, 3.7], [23, 3.5], [29, 3.5], [35, 3.5],
    [40, 6.5, true], [44, 6.5, true], [47, 6, true],
  ];

  let playerCount = 0;

  function drawShading(root) {
    const id = `juggle-anim-${++playerCount}`;
    const defs = svg("defs", {}, root);
    const gradients = {
      body: [[0, "#8f8480"], [0.3, "#ffffff"], [0.6, "#ece6e2"], [1, "#7d726e"]],
      knob: [[0, "#3b2926"], [0.35, "#a07a74"], [1, "#2e201e"]],
    };
    for (const [name, stops] of Object.entries(gradients)) {
      const gradient = svg("linearGradient", { id: `${id}-${name}`, x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
      for (const [offset, color] of stops) svg("stop", { offset, "stop-color": color }, gradient);
    }
    return { id, body: `url(#${id}-body)`, knob: `url(#${id}-knob)` };
  }

  function drawClub(parent, shade) {
    const el = svg("g", { class: "juggle-anim__club" }, parent);
    // Side view of the club, squashed along its axis as it tilts toward the viewer.
    const side = svg("g", {}, el);
    svg("path", {
      d: "M0,-52 C9,-52 15,-42 15,-28 C15,-14 9,-2 4,12 L-4,12 C-9,-2 -15,-14 -15,-28 C-15,-42 -9,-52 0,-52 Z",
      fill: shade.body,
    }, side);
    svg("rect", { x: -3.5, y: 10, width: 7, height: 30, fill: shade.body }, side);
    svg("path", { class: "juggle-anim__club-band", d: "M-11,-12 Q0,-9 11,-12" }, side);
    svg("rect", { x: -7, y: 40, width: 14, height: 7, rx: 3, fill: shade.knob }, side);
    // Cross-sections in both depth orders, so whichever end is nearer the viewer is drawn on top.
    const orders = [CLUB_SECTIONS, [...CLUB_SECTIONS].reverse()].map((sections) => {
      const g = svg("g", {}, el);
      const items = sections.map(([s, r, knob]) => ({
        s, r, ellipse: svg("ellipse", { cx: 0, rx: r, fill: knob ? shade.knob : shade.body }, g),
      }));
      return { g, items };
    });
    return { el, side, orders };
  }

  function drawJuggler(parent, color) {
    const body = svg("g", {}, parent);
    const limb = {
      fill: "none",
      stroke: color,
      "stroke-width": 12,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    };
    svg("line", { ...limb, x1: -SHOULDER, y1: 0, x2: SHOULDER, y2: 0 }, body);
    const arms = {};
    for (const side of [1, -1]) {
      arms[side] = {
        upper: svg("line", { ...limb, x1: SHOULDER * side, y1: 0 }, body),
        forearm: svg("line", limb, body),
        hand: svg("circle", { fill: color }, body),
      };
    }
    svg("circle", { cx: 0, cy: 0, r: 34, fill: color }, body);
    return { body, arms };
  }

  function init(container) {
    const data = JSON.parse(container.dataset.animation);
    const flightBeats = flightDuration(data);
    const tl = buildTimeline(data);
    const labels = data.role_labels || {};
    const label = (role) => labels[role] || role;

    const root = svg("svg", {
      viewBox: `0 0 ${data.width} ${data.height}`,
      role: "img",
      "aria-label": "Top-down animation of the pattern",
    }, container);
    svg("rect", {
      class: "juggle-anim__floor",
      x: 1, y: 1, width: data.width - 2, height: data.height - 2, rx: 8,
    }, root);

    const figures = data.jugglers.map((j) => ({
      name: j.name,
      ...drawJuggler(root, j.color),
      text: svg("text", { class: "juggle-anim__label" }, root),
      role: null,
    }));
    const shade = drawShading(root);
    const arrowId = `${shade.id}-arrow`;
    const marker = svg("marker", {
      id: arrowId, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto",
    }, root.querySelector("defs"));
    svg("path", { class: "juggle-anim__aim-head", d: "M0,0 L10,5 L0,10 Z" }, marker);
    const aims = [0, 1, 2, 3].map(() =>
      svg("line", { class: "juggle-anim__aim", "marker-end": `url(#${arrowId})` }, root));
    const clubs = Array.from({ length: (flightBeats + 3) * data.jugglers.length }, () => drawClub(root, shade));

    const controls = document.createElement("div");
    controls.className = "juggle-anim__controls";
    container.appendChild(controls);

    function button(text, title, onClick) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = title;
      b.addEventListener("click", onClick);
      controls.appendChild(b);
      return b;
    }

    let t = 0;
    let speed = 1;
    let playing = false;
    let last = 0;
    let sceneListener = null;
    let sceneFrame = null;

    container.juggleAnim3D = {
      data,
      setListener(listener) {
        sceneListener = listener;
        if (listener) render();
      },
    };

    button("< Beat", "Previous beat", () => {
      pause();
      t = mod(Math.ceil(t - EPS) - 1, tl.length);
      render();
    });
    const playButton = button("Play", "Play or pause", () => (playing ? pause() : play()));
    button("Beat >", "Next beat", () => {
      pause();
      t = mod(Math.floor(t + EPS) + 1, tl.length);
      render();
    });

    const select = document.createElement("select");
    select.title = "Speed";
    for (const s of SPEEDS) select.add(new Option(`${s}\u00d7`, s, s === 1, s === 1));
    select.addEventListener("change", () => (speed = Number(select.value)));
    controls.appendChild(select);

    const status = document.createElement("div");
    status.className = "juggle-anim__status";
    controls.appendChild(status);
    let moveName = null;
    if (data.improvise) {
      moveName = document.createElement("div");
      moveName.className = "juggle-anim__status";
      controls.appendChild(moveName);
    }

    function setLabel(fig, role) {
      if (fig.role === role) return;
      fig.role = role;
      fig.text.textContent = "";
      const words = label(role).split(" ");
      const lines = words.length > 1 ? [words.slice(0, -1).join(" "), words[words.length - 1]] : words;
      lines.forEach((line, k) => {
        const dy = k === 0 ? `${-(lines.length - 1) * 0.6}em` : "1.2em";
        svg("tspan", { x: 0, dy }, fig.text).textContent = line;
      });
    }

    // heading: direction the club's head points; it spins end over end in the vertical plane along it.
    // tilt0/tilt1: how far the head is raised (degrees) when thrown and when caught.
    function placeClub(club, start, end, heading, u, tilt0 = 0, tilt1 = 0, height0 = 145, height1 = height0) {
      const x = start[0] + (end[0] - start[0]) * u;
      const y = start[1] + (end[1] - start[1]) * u;
      const scale = CLUB_SCALE * (1 + 0.3 * Math.sin(Math.PI * u));
      const spin = ((tilt0 + (360 * flightBeats + tilt1 - tilt0) * u) * Math.PI) / 180;
      const along = Math.cos(spin);
      const up = Math.sin(spin);
      if (sceneFrame) {
        const height = height0 + (height1 - height0) * u + 180 * 4 * u * (1 - u) * ((flightBeats + CATCH_DELAY) / (1 + CATCH_DELAY)) ** 2;
        sceneFrame.clubs.push({ x, y, height, heading, spin, flight: u });
      }
      club.el.setAttribute("transform", `translate(${x} ${y}) rotate(${heading}) scale(${scale})`);
      club.side.setAttribute("transform", `scale(1 ${along})`);
      // The head is nearer the viewer when up > 0, so draw the sections from knob to head.
      const [shown, hidden] = up > 0 ? [club.orders[1], club.orders[0]] : [club.orders[0], club.orders[1]];
      hidden.g.style.display = "none";
      shown.g.style.display = "";
      for (const item of shown.items) {
        item.ellipse.setAttribute("cy", item.s * along);
        item.ellipse.setAttribute("ry", item.r * Math.abs(up));
      }
    }

    const poseOf = (name, time) =>
      poseAt(tl.tracks[name], mod(motionTime(tl.holds[name], mod(time, tl.length)), tl.length));
    const sideAt = (beat) => (mod(beat, 2) === 0 ? 1 : -1);

    const passTo = {};
    for (const j of data.jugglers) passTo[j.name] = new Map();
    for (const pass of tl.passes) {
      const [j1, j2] = pass.jugglers;
      passTo[j1].set(pass.t, j2);
      passTo[j2].set(pass.t, j1);
    }
    const passesAt = (name, beat) => passTo[name].has(mod(beat, tl.length));

    // Where the partner's catching hand will be, roughly: just outside their shoulder.
    function catchPoint(name, beat) {
      const partner = passTo[name].get(mod(beat, tl.length));
      const local = [sideAt(beat + flightBeats) * (CATCH_ARM.elbow + 5), -(ELBOW_FORWARD + FOREARM * 0.85)];
      return toWorld(poseOf(partner, beat + flightBeats + CATCH_DELAY), local);
    }

    // A passing forearm points straight at the catch point.
    function armFor(name, beat) {
      if (!passesAt(name, beat)) return SELF_ARM;
      const side = sideAt(beat);
      const aim = toLocal(poseOf(name, beat), catchPoint(name, beat));
      const dx = aim[0] - side * PASS_ARM.elbow;
      const dy = aim[1] + ELBOW_FORWARD;
      return {
        elbow: PASS_ARM.elbow,
        angle: (Math.atan2(-side * dx, -dy) * 180) / Math.PI,
        tilt: PASS_ARM.tilt,
      };
    }

    // A pass thrown on the beat before this hand's throw at `beat` is caught by this hand just after it.
    const catchesPass = (name, beat) => passesAt(name, beat - flightBeats);

    // The arm swings from where its last throw went, out to the side to catch, then to where its next throw will go.
    function armAt(name, side, time) {
      let next = Math.ceil(time - EPS);
      if (sideAt(next) !== side) next++;
      let start = next - 2;
      let end = next;
      let from = armFor(name, start);
      let to = armFor(name, next);
      // After a pass, the hand catches the next self on the opposite side of where the pass went, so the two don't overlap.
      const afterPass = from.angle > 15 ? SELF_CATCH_ARM : SELF_ARM;
      const catchArm = catchesPass(name, start) ? CATCH_ARM : passesAt(name, start) ? afterPass : SELF_CATCH_ARM;
      const caught = start + CATCH_DELAY;
      if (time < caught) {
        to = catchArm;
        end = caught;
      } else {
        // The hand waits in its catching position and only winds up for the next throw just before it.
        from = catchArm;
        start = Math.max(caught, next - WIND_UP_BEATS);
        if (time < start) return { ...catchArm };
      }
      const u = (time - start) / (end - start);
      const w = u * u * (3 - 2 * u);
      return {
        elbow: from.elbow + (to.elbow - from.elbow) * w,
        angle: from.angle + (to.angle - from.angle) * w,
        tilt: from.tilt + (to.tilt - from.tilt) * w,
      };
    }

    // Arm geometry in the juggler's own frame: x to the right, negative y straight ahead.
    function armLocal(name, side, time) {
      const arm = armAt(name, side, time);
      const a = (arm.angle * Math.PI) / 180;
      const dir = [-side * Math.sin(a), -Math.cos(a)];
      // Seen from above, a raised forearm looks shorter.
      const reach = FOREARM * Math.cos((liftAt(time, side) * ARM_LIFT_DEG * Math.PI) / 180);
      const elbow = [side * arm.elbow, -ELBOW_FORWARD];
      const hand = [elbow[0] + dir[0] * reach, elbow[1] + dir[1] * reach];
      return { elbow, hand, dir, angle: arm.angle, tilt: arm.tilt };
    }

    function moveArms(fig, time) {
      for (const side of [1, -1]) {
        const { elbow, hand } = armLocal(fig.name, side, time);
        const parts = fig.arms[side];
        parts.upper.setAttribute("x2", elbow[0]);
        parts.upper.setAttribute("y2", elbow[1]);
        parts.forearm.setAttribute("x1", elbow[0]);
        parts.forearm.setAttribute("y1", elbow[1]);
        parts.forearm.setAttribute("x2", hand[0]);
        parts.forearm.setAttribute("y2", hand[1]);
        parts.hand.setAttribute("cx", hand[0]);
        parts.hand.setAttribute("cy", hand[1]);
        // A raised hand is closer to the viewer, so draw it slightly larger.
        parts.hand.setAttribute("r", 8 + 4 * liftAt(time, side));
      }
    }

    // Centre of a club held by the handle, pointing along the forearm, in the juggler's own frame.
    function heldLocal(name, side, time) {
      const { hand, dir, tilt } = armLocal(name, side, time);
      const offset = HELD_OFFSET * Math.cos((tilt * Math.PI) / 180);
      return [hand[0] + dir[0] * offset, hand[1] + dir[1] * offset];
    }

    function heldAt(name, side, time) {
      return toWorld(poseOf(name, time), heldLocal(name, side, time));
    }

    function heldHeading(name, side, time) {
      return poseOf(name, time)[2] - side * armAt(name, side, time).angle;
    }

    function heldHeight(name, side, time) {
      return 115 + Math.sin(liftAt(time, side) * Math.PI / 4) * FOREARM
        + HELD_OFFSET * Math.sin(armAt(name, side, time).tilt * Math.PI / 180);
    }

    function placePass(club, from, to, beat, u) {
      const side = sideAt(beat);
      const receiverSide = sideAt(beat + flightBeats);
      const start = heldAt(from, side, beat);
      const end = heldAt(to, receiverSide, beat + flightBeats + CATCH_DELAY);
      const heading = (Math.atan2(end[0] - start[0], start[1] - end[1]) * 180) / Math.PI;
      const caught = beat + flightBeats + CATCH_DELAY;
      // Not drawn; scripts/generate_obsidian_animations.py uses it to follow each club.
      club.el.hands = [`${from} ${side}`, `${to} ${receiverSide}`, mod(beat, tl.length)];
      placeClub(club, start, end, heading, u, armAt(from, side, beat).tilt, armAt(to, receiverSide, caught).tilt,
        heldHeight(from, side, beat), heldHeight(to, receiverSide, caught));
    }

    // A self travels with the juggler, so its path is worked out in the juggler's own frame.
    function placeSelf(club, name, beat, u) {
      const side = sideAt(beat);
      const receiverSide = sideAt(beat + flightBeats);
      const caught = beat + flightBeats + CATCH_DELAY;
      const from = heldLocal(name, side, beat);
      const to = heldLocal(name, receiverSide, caught);
      const pose = poseOf(name, t);
      const point = toWorld(pose, [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u]);
      const thrownArm = armAt(name, side, beat);
      const catchArm = armAt(name, receiverSide, caught);
      const turn = turnBetween(side * thrownArm.angle, receiverSide * catchArm.angle, u);
      club.el.hands = [`${name} ${side}`, `${name} ${receiverSide}`, mod(beat, tl.length)];
      placeClub(club, point, point, pose[2] - turn, u, thrownArm.tilt, catchArm.tilt,
        heldHeight(name, side, beat), heldHeight(name, receiverSide, caught));
    }

    // Between catching and throwing, a hand holds one club.
    function placeHeld(club, name, side) {
      const centre = heldAt(name, side, t);
      club.el.hands = [`${name} ${side}`];
      placeClub(club, centre, centre, heldHeading(name, side, t), 0, armAt(name, side, t).tilt, 0,
        heldHeight(name, side, t));
    }

    function render() {
      const beat = mod(Math.floor(t + EPS), tl.length);
      const iterationIndex = Math.floor(beat / tl.count);
      const roleOf = {};
      for (const [role, name] of Object.entries(tl.iterations[iterationIndex].assign)) roleOf[name] = role;
      sceneFrame = sceneListener ? { figures: [], clubs: [] } : null;

      for (const fig of figures) {
        const [x, y, facing] = poseOf(fig.name, t);
        if (sceneFrame) {
          sceneFrame.figures.push({
            name: fig.name,
            role: label(roleOf[fig.name]),
            pose: [x, y, facing],
            arms: [1, -1].map((side) => ({ side, ...armLocal(fig.name, side, t), lift: liftAt(t, side) })),
          });
        }
        fig.body.setAttribute("transform", `translate(${x} ${y}) rotate(${facing})`);
        moveArms(fig, t);
        fig.text.setAttribute("transform", `translate(${x} ${y})`);
        setLabel(fig, roleOf[fig.name]);
      }

      let used = 0;
      const take = () => (used < clubs.length ? clubs[used++] : null);
      for (let b = Math.floor(t + EPS) - flightBeats; b <= Math.floor(t + EPS); b++) {
        const u = (t - b) / (flightBeats + CATCH_DELAY);
        if (u >= 1) continue;
        const passing = new Set();
        for (const pass of tl.passes) {
          if (pass.t !== mod(b, tl.length)) continue;
          const [j1, j2] = pass.jugglers;
          for (const [from, to] of [[j1, j2], [j2, j1]]) {
            passing.add(from);
            const club = take();
            if (club) placePass(club, from, to, b, u);
          }
        }
        for (const fig of figures) {
          if (passing.has(fig.name)) continue;
          const club = take();
          if (club) placeSelf(club, fig.name, b, u);
        }
      }
      for (const fig of figures) {
        for (const side of [1, -1]) {
          let thrown = Math.floor(t + EPS);
          if (sideAt(thrown) !== side) thrown--;
          // Empty-handed between throwing and catching the next club.
          if (t < thrown + CATCH_DELAY) continue;
          const club = take();
          if (club) placeHeld(club, fig.name, side);
        }
      }
      clubs.forEach((club, k) => (club.el.style.display = k < used ? "" : "none"));

      // Around the moment of each pass, an arrow shows who is passing to whom.
      let aimed = 0;
      for (const pass of tl.passes) {
        const offset = mod(t - pass.t + tl.length / 2, tl.length) - tl.length / 2;
        if (Math.abs(offset) > AIM_WINDOW) continue;
        const b = t - offset;
        const [j1, j2] = pass.jugglers;
        for (const [from, to] of [[j1, j2], [j2, j1]]) {
          const line = aims[aimed++];
          if (!line) continue;
          const start = heldAt(from, sideAt(b), b);
          const end = heldAt(to, sideAt(b + flightBeats), b + flightBeats + CATCH_DELAY);
          line.setAttribute("x1", start[0]);
          line.setAttribute("y1", start[1]);
          line.setAttribute("x2", end[0]);
          line.setAttribute("y2", end[1]);
          line.style.opacity = 1 - Math.abs(offset) / AIM_WINDOW;
        }
      }
      aims.forEach((line, k) => (line.style.display = k < aimed ? "" : "none"));

      const text = `Beat ${(beat % tl.count) + 1}, iteration ${iterationIndex + 1}`;
      if (status.textContent !== text) status.textContent = text;
      if (moveName) {
        const move = `Runner: ${tl.iterations[iterationIndex].label}`;
        if (moveName.textContent !== move) moveName.textContent = move;
      }
      if (sceneListener) sceneListener(sceneFrame);
      sceneFrame = null;
    }

    function tick(now) {
      if (!playing) return;
      t = mod(t + ((now - last) / BEAT_DURATION_MS) * speed, tl.length);
      last = now;
      render();
      requestAnimationFrame(tick);
    }

    function play() {
      playing = true;
      playButton.textContent = "Pause";
      last = performance.now();
      requestAnimationFrame(tick);
    }

    function pause() {
      playing = false;
      playButton.textContent = "Play";
    }

    const pathData = (points) => "M" + points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" L");

    // Distance from a point to the edge of a juggler's drawn figure (body, shoulders, arms, hands).
    function distanceToFigure(name, time, point) {
      const p = toLocal(poseOf(name, time), point);
      const limb = LIMB_WIDTH / 2;
      let d = Math.min(
        Math.hypot(p[0], p[1]) - BODY_RADIUS,
        segmentDistance(p, [-SHOULDER, 0], [SHOULDER, 0]) - limb,
      );
      for (const side of [1, -1]) {
        const { elbow, hand } = armLocal(name, side, time);
        d = Math.min(
          d,
          segmentDistance(p, [side * SHOULDER, 0], elbow) - limb,
          segmentDistance(p, elbow, hand) - limb,
          Math.hypot(p[0] - hand[0], p[1] - hand[1]) - MAX_HAND_RADIUS,
        );
      }
      return d;
    }

    // One panel: everyone at the moment of the pass, with their path and turn until the next pass.
    function drawStill(pass, end, roleOf, panel) {
      const figure = document.createElement("figure");
      const iteration = Math.floor(pass.t / tl.count) + 1;
      const beat = (pass.t % tl.count) + 1;
      const still = svg("svg", {
        viewBox: `0 0 ${data.width} ${data.height}`,
        role: "img",
        "aria-label": `Iteration ${iteration}, beat ${beat}`,
      }, figure);
      svg("rect", {
        class: "juggle-anim__floor",
        x: 1, y: 1, width: data.width - 2, height: data.height - 2, rx: 8,
      }, still);
      const defs = svg("defs", {}, still);

      const steps = Math.max(1, Math.round((end - pass.t) / STILL_STEP));
      const overlays = [];
      data.jugglers.forEach((j, k) => {
        const id = `${shade.id}-still-${panel}-${k}`;
        const marker = svg("marker", {
          id, viewBox: "0 0 10 10", refX: 5, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto",
        }, defs);
        svg("path", { d: "M0,0 L10,5 L0,10 Z", fill: j.color }, marker);

        const poses = [];
        for (let s = 0; s <= steps; s++) poses.push(poseOf(j.name, pass.t + ((end - pass.t) * s) / steps));
        const [x0, y0, f0] = poses[0];
        const [x1, y1] = poses[poses.length - 1];
        // While the end position still overlaps the juggler, the ghost and arrow add nothing.
        if (distanceToFigure(j.name, pass.t, [x1, y1]) >= BODY_RADIUS + MIN_GAP) {
          svg("circle", { class: "juggle-anim__ghost", cx: x1, cy: y1, r: BODY_RADIUS, fill: j.color }, still);
          svg("path", {
            class: "juggle-anim__move", d: pathData(poses), stroke: j.color, "marker-end": `url(#${id})`,
          }, still);
        }
        let turn = 0;
        for (let s = 1; s < poses.length; s++) turn += mod(poses[s][2] - poses[s - 1][2] + 180, 360) - 180;
        if (Math.abs(turn) >= MIN_TURN) {
          const arc = [];
          for (let s = 0; s <= 24; s++) {
            const a = ((f0 + (turn * s) / 24) * Math.PI) / 180;
            arc.push([x0 + TURN_RADIUS * Math.sin(a), y0 - TURN_RADIUS * Math.cos(a)]);
          }
          overlays.push({ class: "juggle-anim__turn", d: pathData(arc), stroke: j.color, "marker-end": `url(#${id})` });
        }
      });

      for (const j of data.jugglers) {
        const fig = { name: j.name, ...drawJuggler(still, j.color), text: svg("text", { class: "juggle-anim__label" }, still) };
        const [x, y, facing] = poseOf(j.name, pass.t);
        fig.body.setAttribute("transform", `translate(${x} ${y}) rotate(${facing})`);
        moveArms(fig, pass.t);
        fig.text.setAttribute("transform", `translate(${x} ${y})`);
        setLabel(fig, roleOf[j.name]);
      }
      for (const attrs of overlays) svg("path", attrs, still);

      const side = sideAt(pass.t);
      const [j1, j2] = pass.jugglers;
      for (const [from, to] of [[j1, j2], [j2, j1]]) {
        const start = heldAt(from, side, pass.t);
        const stop = heldAt(to, sideAt(pass.t + flightBeats), pass.t + flightBeats + CATCH_DELAY);
        svg("line", {
          class: "juggle-anim__aim",
          x1: start[0], y1: start[1], x2: stop[0], y2: stop[1],
          "marker-end": `url(#${arrowId})`,
        }, still);
      }

      const caption = document.createElement("figcaption");
      caption.textContent = `Beat ${beat}: ${label(pass.roles[0])} \u2194 ${label(pass.roles[1])}`;
      figure.appendChild(caption);
      return figure;
    }

    // Shows the full cycle, marking where the roles are back where they started (the halfway point).
    function drawStills() {
      const first = tl.iterations[0].assign;
      const repeat = tl.iterations.findIndex(
        (it, i) => i > 0 && Object.keys(first).every((r) => it.assign[r] === first[r]));

      const details = document.createElement("details");
      details.className = "juggle-anim__stills";
      const summary = document.createElement("summary");
      summary.textContent = "Diagram of each pass";
      details.appendChild(summary);
      container.appendChild(details);

      const passes = [...tl.passes].sort((a, b) => a.t - b.t);
      let panel = 0;
      for (let i = 0; i < tl.iterations.length; i++) {
        if (i === repeat) {
          const halfway = document.createElement("p");
          halfway.className = "juggle-anim__halfway";
          const otherHand = (repeat * tl.count) % 2 === 1;
          halfway.textContent = otherHand
            ? "Halfway: everyone is back in their starting role, now passing with the other hand."
            : "Halfway: everyone is back in their starting role.";
          details.appendChild(halfway);
        }
        const title = document.createElement("p");
        title.className = "juggle-anim__iteration-title";
        title.textContent = `Iteration ${i + 1}`;
        const grid = document.createElement("div");
        grid.className = "juggle-anim__iteration";
        grid.style.gridTemplateColumns = `repeat(${data.passes.length}, minmax(0, 1fr))`;
        details.append(title, grid);
        const roleOf = {};
        for (const [role, name] of Object.entries(tl.iterations[i].assign)) roleOf[name] = role;
        passes.forEach((pass, k) => {
          if (Math.floor(pass.t / tl.count) !== i) return;
          const next = k + 1 < passes.length ? passes[k + 1].t : passes[0].t + tl.length;
          grid.appendChild(drawStill(pass, next, roleOf, panel++));
        });
      }
    }

    render();
    if (!data.improvise) drawStills();
  }

  document.querySelectorAll(".juggle-anim[data-animation]").forEach(init);
})();
