// Top-down animation player for passing patterns. Data comes from animation.yml via hooks/pattern_meta.py.
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SHOULDER = 55;
  const ELBOW_FORWARD = 15;
  const FOREARM = 40;
  const ARM_LIFT_DEG = 45;
  // Elbow distance from the body's centre line, and forearm angle inward from straight ahead.
  const PASS_ARM = { elbow: 40, angle: 0 };
  const SELF_ARM = { elbow: 55, angle: 45 };
  // With 3 clubs each and a throw every beat, a club is in the air for 2 beats and in the hand for 1.
  const FLIGHT_BEATS = 2;
  const CLUB_SCALE = 0.75;
  const HELD_OFFSET = 30 * CLUB_SCALE;
  const SPEEDS = [0.5, 1, 2, 3];
  const EPS = 1e-6;

  function svg(name, attrs, parent) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    if (parent) parent.appendChild(node);
    return node;
  }

  function mod(a, n) {
    return ((a % n) + n) % n;
  }

  function mirror(pose, kind, width, height) {
    const [x, y, facing] = pose;
    if (kind === "top_bottom") return [x, height - y, mod(180 - facing, 360)];
    if (kind === "left_right") return [width - x, y, mod(-facing, 360)];
    return pose;
  }

  function buildTimeline(data) {
    const count = data.count;
    const roles = Object.keys(data.start_roles);
    const next = data.next_iteration || {};
    const flip = next.mirror || "none";
    const roleSource = next.roles || {};

    // Run iterations until roles, mirroring and the throwing hand are all back where they started.
    const iterations = [];
    let assign = { ...data.start_roles };
    for (let i = 1; i <= 100; i++) {
      iterations.push({ assign, mirrored: flip !== "none" && i % 2 === 0 });
      const following = {};
      for (const role of roles) following[role] = assign[roleSource[role] || role];
      assign = following;
      const rolesRepeat = roles.every((r) => assign[r] === data.start_roles[r]);
      if (rolesRepeat && (flip === "none" || i % 2 === 0) && (i * count) % 2 === 0) break;
    }
    const length = iterations.length * count;

    const tracks = {};
    for (const juggler of data.jugglers) tracks[juggler.name] = [];
    iterations.forEach((it, i) => {
      for (const kf of data.keyframes) {
        for (const role of roles) {
          if (!kf[role]) continue;
          const pose = it.mirrored ? mirror(kf[role], flip, data.width, data.height) : kf[role];
          tracks[it.assign[role]].push({ t: i * count + kf.beat - 1, pose });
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
        });
      }
    });

    return { iterations, tracks, passes, length, count };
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
    return { body: `url(#${id}-body)`, knob: `url(#${id}-knob)` };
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
    const clubs = Array.from({ length: 4 * data.jugglers.length }, () => drawClub(root, shade));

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

    button("\u2039 Beat", "Previous beat", () => {
      pause();
      t = mod(Math.ceil(t - EPS) - 1, tl.length);
      render();
    });
    const playButton = button("Play", "Play or pause", () => (playing ? pause() : play()));
    button("Beat \u203a", "Next beat", () => {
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
    function placeClub(club, start, end, heading, u) {
      const x = start[0] + (end[0] - start[0]) * u;
      const y = start[1] + (end[1] - start[1]) * u;
      const scale = CLUB_SCALE * (1 + 0.3 * Math.sin(Math.PI * u));
      const along = Math.cos(2 * Math.PI * u);
      const up = Math.sin(2 * Math.PI * u);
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

    const poseOf = (name, time) => poseAt(tl.tracks[name], mod(time, tl.length));
    const sideAt = (beat) => (mod(beat, 2) === 0 ? 1 : -1);

    const passBeats = {};
    for (const j of data.jugglers) passBeats[j.name] = new Set();
    for (const pass of tl.passes) for (const name of pass.jugglers) passBeats[name].add(pass.t);
    const armFor = (name, beat) => (passBeats[name].has(mod(beat, tl.length)) ? PASS_ARM : SELF_ARM);

    // The arm swings from where its last throw went to where its next throw will go.
    function armAt(name, side, time) {
      let next = Math.ceil(time - EPS);
      if (sideAt(next) !== side) next++;
      const from = armFor(name, next - 2);
      const to = armFor(name, next);
      const u = (time - next + 2) / 2;
      const w = u * u * (3 - 2 * u);
      return {
        elbow: from.elbow + (to.elbow - from.elbow) * w,
        angle: from.angle + (to.angle - from.angle) * w,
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
      return { elbow, hand, dir, angle: arm.angle };
    }

    function moveArms(fig) {
      for (const side of [1, -1]) {
        const { elbow, hand } = armLocal(fig.name, side, t);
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
        parts.hand.setAttribute("r", 8 + 4 * liftAt(t, side));
      }
    }

    // Centre of a club held by the handle, pointing along the forearm.
    function heldAt(name, side, time) {
      const { hand, dir } = armLocal(name, side, time);
      return toWorld(poseOf(name, time), [hand[0] + dir[0] * HELD_OFFSET, hand[1] + dir[1] * HELD_OFFSET]);
    }

    function heldHeading(name, side, time) {
      return poseOf(name, time)[2] - side * armAt(name, side, time).angle;
    }

    function placePass(club, from, to, beat, u) {
      const side = sideAt(beat);
      const start = heldAt(from, side, beat);
      const end = heldAt(to, -side, beat + FLIGHT_BEATS);
      const heading = (Math.atan2(end[0] - start[0], start[1] - end[1]) * 180) / Math.PI;
      placeClub(club, start, end, heading, u);
    }

    function placeSelf(club, name, beat, u) {
      const side = sideAt(beat);
      const start = heldAt(name, side, beat);
      const end = heldAt(name, -side, beat + FLIGHT_BEATS);
      const heading = turnBetween(heldHeading(name, side, beat), heldHeading(name, -side, beat + FLIGHT_BEATS), u);
      placeClub(club, start, end, heading, u);
    }

    // The club caught 2 beats after its throw stays in the hand until that hand throws again.
    function placeHeld(club, name) {
      const side = sideAt(Math.floor(t + EPS) + 1);
      const centre = heldAt(name, side, t);
      placeClub(club, centre, centre, heldHeading(name, side, t), 0);
    }

    function render() {
      const beat = mod(Math.floor(t + EPS), tl.length);
      const iterationIndex = Math.floor(beat / tl.count);
      const roleOf = {};
      for (const [role, name] of Object.entries(tl.iterations[iterationIndex].assign)) roleOf[name] = role;

      for (const fig of figures) {
        const [x, y, facing] = poseAt(tl.tracks[fig.name], t);
        fig.body.setAttribute("transform", `translate(${x} ${y}) rotate(${facing})`);
        moveArms(fig);
        fig.text.setAttribute("transform", `translate(${x} ${y})`);
        setLabel(fig, roleOf[fig.name]);
      }

      let used = 0;
      const take = () => (used < clubs.length ? clubs[used++] : null);
      for (let b = Math.floor(t + EPS) - FLIGHT_BEATS + 1; b <= Math.floor(t + EPS); b++) {
        const u = (t - b) / FLIGHT_BEATS;
        const passing = new Set();
        for (const pass of tl.passes) {
          if (pass.t !== mod(b, tl.length)) continue;
          const [j1, j2] = pass.jugglers;
          for (const [from, to] of [[j1, j2], [j2, j1]]) {
            const club = take();
            if (club) placePass(club, from, to, b, u);
            passing.add(from);
          }
        }
        for (const fig of figures) {
          if (passing.has(fig.name)) continue;
          const club = take();
          if (club) placeSelf(club, fig.name, b, u);
        }
      }
      for (const fig of figures) {
        const club = take();
        if (club) placeHeld(club, fig.name);
      }
      clubs.forEach((club, k) => (club.el.style.display = k < used ? "" : "none"));

      const text = `Beat ${(beat % tl.count) + 1}, iteration ${iterationIndex + 1}`;
      if (status.textContent !== text) status.textContent = text;
    }

    function tick(now) {
      if (!playing) return;
      t = mod(t + ((now - last) / 1000) * speed, tl.length);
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

    render();
  }

  document.querySelectorAll(".juggle-anim[data-animation]").forEach(init);
})();
