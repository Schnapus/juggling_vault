// Top-down animation player for passing patterns. Data comes from animation.yml via hooks/pattern_meta.py.
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const HAND_SIDE = 50;
  const HAND_FORWARD = 55;
  const FLIGHT_BEATS = 1;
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

  // side: 1 = right hand, -1 = left hand.
  function handAt(pose, side) {
    const r = (pose[2] * Math.PI) / 180;
    const forward = [Math.sin(r), -Math.cos(r)];
    const right = [Math.cos(r), Math.sin(r)];
    return [
      pose[0] + right[0] * side * HAND_SIDE + forward[0] * HAND_FORWARD,
      pose[1] + right[1] * side * HAND_SIDE + forward[1] * HAND_FORWARD,
    ];
  }

  function drawClub(parent) {
    const club = svg("g", { class: "juggle-anim__club" }, parent);
    svg("path", { d: "M0,-50 L12,-20 L7,12 L-7,12 L-12,-20 Z" }, club);
    svg("line", { x1: 0, y1: 12, x2: 0, y2: 42 }, club);
    svg("circle", { cx: 0, cy: 45, r: 5 }, club);
    return club;
  }

  function drawJuggler(parent, color) {
    const body = svg("g", {}, parent);
    svg("polyline", {
      points: `${-HAND_SIDE},${-HAND_FORWARD} -55,-15 -55,0 55,0 55,-15 ${HAND_SIDE},${-HAND_FORWARD}`,
      fill: "none",
      stroke: color,
      "stroke-width": 12,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }, body);
    svg("circle", { cx: 0, cy: 0, r: 34, fill: color }, body);
    return body;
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
      body: drawJuggler(root, j.color),
      text: svg("text", { class: "juggle-anim__label" }, root),
      role: null,
    }));
    const clubs = [0, 1, 2, 3].map(() => drawClub(root));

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

    function placeClub(club, pass, from, to, u) {
      const side = mod(pass.t, 2) === 0 ? 1 : -1;
      const start = handAt(poseAt(tl.tracks[from], pass.t), side);
      const end = handAt(poseAt(tl.tracks[to], pass.t + FLIGHT_BEATS), -side);
      const x = start[0] + (end[0] - start[0]) * u;
      const y = start[1] + (end[1] - start[1]) * u;
      const heading = (Math.atan2(end[0] - start[0], start[1] - end[1]) * 180) / Math.PI;
      const scale = 1 + 0.3 * Math.sin(Math.PI * u);
      // Clubs spin end over end in a vertical plane, so from above they only foreshorten along the flight line.
      const spin = Math.cos(2 * Math.PI * u);
      const length = Math.sign(spin || 1) * Math.max(Math.abs(spin), 0.15);
      club.setAttribute("transform", `translate(${x} ${y}) rotate(${heading}) scale(${scale} ${scale * length})`);
    }

    function render() {
      const beat = mod(Math.floor(t + EPS), tl.length);
      const iterationIndex = Math.floor(beat / tl.count);
      const roleOf = {};
      for (const [role, name] of Object.entries(tl.iterations[iterationIndex].assign)) roleOf[name] = role;

      for (const fig of figures) {
        const [x, y, facing] = poseAt(tl.tracks[fig.name], t);
        fig.body.setAttribute("transform", `translate(${x} ${y}) rotate(${facing})`);
        fig.text.setAttribute("transform", `translate(${x} ${y})`);
        setLabel(fig, roleOf[fig.name]);
      }

      let used = 0;
      for (const pass of tl.passes) {
        const u = (t - pass.t) / FLIGHT_BEATS;
        if (u < 0 || u >= 1) continue;
        const [j1, j2] = pass.jugglers;
        for (const [from, to] of [[j1, j2], [j2, j1]]) {
          if (used < clubs.length) placeClub(clubs[used++], pass, from, to, u);
        }
      }
      clubs.forEach((club, k) => (club.style.display = k < used ? "" : "none"));

      const hand = beat % 2 === 0 ? "right" : "left";
      const pass = tl.passes.find((p) => p.t === beat);
      let text = `Iteration ${iterationIndex + 1} of ${tl.iterations.length} \u00b7 Beat ${(beat % tl.count) + 1} \u00b7 `;
      text += pass ? `${label(pass.roles[0])} \u2194 ${label(pass.roles[1])} (${hand} hand)` : "selfs";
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
