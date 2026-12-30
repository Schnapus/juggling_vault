import * as THREE from "./three.module.min.js";
import { OrbitControls } from "./OrbitControls.js";

function init(container) {
  const player = container.juggleAnim3D;
  if (!player) return;
  const { data } = player;
  const svg = container.querySelector("svg");
  const controls = container.querySelector(".juggle-anim__controls");
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.textContent = "3D view";
  toggle.setAttribute("aria-pressed", "false");
  controls.insertBefore(toggle, controls.querySelector(".juggle-anim__status"));

  let view = null;
  toggle.addEventListener("click", () => {
    if (!view) {
      try {
        view = createView(container, data, svg);
      } catch (error) {
        toggle.disabled = true;
        toggle.title = "3D view is unavailable in this browser";
        console.error("Could not initialize the 3D view", error);
        return;
      }
    }
    const active = toggle.getAttribute("aria-pressed") !== "true";
    toggle.setAttribute("aria-pressed", String(active));
    toggle.textContent = active ? "Top view" : "3D view";
    svg.hidden = active;
    svg.style.display = active ? "none" : "";
    view.canvas.hidden = !active;
    view.canvas.style.display = active ? "block" : "none";
    player.setListener(active ? view.update : null);
    if (active) view.resize();
  });
}

function createView(container, data, svg) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(getComputedStyle(container).getPropertyValue("--md-default-bg-color").trim() || "#ffffff");
  const camera = new THREE.PerspectiveCamera(42, 1, 1, 10000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.className = "juggle-anim__scene";
  renderer.domElement.setAttribute("aria-label", "3D animation of the pattern. Use arrow keys to rotate the view.");
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.tabIndex = 0;
  renderer.domElement.title = "Drag or use arrow keys to rotate; scroll to zoom";
  renderer.domElement.hidden = true;
  svg.insertAdjacentElement("afterend", renderer.domElement);

  const centre = new THREE.Vector3(data.width / 2, data.flight_beats === 2 ? 240 : 70, data.height / 2);
  const span = Math.max(data.width, data.height);
  camera.position.set(centre.x + span * 0.75, centre.y + span * 0.85, centre.z + span * 0.9);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.copy(centre);
  orbit.minDistance = span * 0.3;
  orbit.maxDistance = span * 4;
  orbit.maxPolarAngle = Math.PI / 2;
  orbit.enablePan = false;
  orbit.update();
  orbit.addEventListener("change", () => renderer.render(scene, camera));
  renderer.domElement.addEventListener("keydown", (event) => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!directions[event.key]) return;
    event.preventDefault();
    const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    spherical.theta += directions[event.key][0] * 0.15;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + directions[event.key][1] * 0.15, 0.01, orbit.maxPolarAngle);
    camera.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(spherical));
    orbit.update();
  });

  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2));
  const light = new THREE.DirectionalLight(0xffffff, 1.2);
  light.position.set(-200, 600, 300);
  scene.add(light);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(data.width, data.height),
    new THREE.MeshStandardMaterial({ color: 0xe7ebe9, roughness: 1, side: THREE.DoubleSide }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(data.width / 2, -1, data.height / 2);
  scene.add(floor);
  const grid = new THREE.GridHelper(span, 10, 0xa6b1ae, 0xcbd3d0);
  grid.position.set(data.width / 2, 0, data.height / 2);
  scene.add(grid);

  const sphere = new THREE.SphereGeometry(1, 16, 12);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12);
  const white = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x464747, roughness: 0.75 });
  const figures = new Map();
  function ball(material, radius) {
    const mesh = new THREE.Mesh(sphere, material);
    mesh.scale.setScalar(radius);
    scene.add(mesh);
    return mesh;
  }
  function limb(material, width) {
    const mesh = new THREE.Mesh(cylinder, material);
    mesh.userData.width = width;
    scene.add(mesh);
    return mesh;
  }
  function segment(mesh, start, end) {
    const delta = new THREE.Vector3().subVectors(end, start);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.scale.set(mesh.userData.width, delta.length(), mesh.userData.width);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  }
  for (const juggler of data.jugglers) {
    const material = new THREE.MeshStandardMaterial({ color: juggler.color, roughness: 0.7 });
    const labelCanvas = document.createElement("canvas");
    labelCanvas.width = 512;
    labelCanvas.height = 96;
    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture, depthTest: false }));
    label.scale.set(150, 28, 1);
    label.renderOrder = 1;
    scene.add(label);
    figures.set(juggler.name, {
      label, labelCanvas, labelTexture, role: null,
      head: ball(material, 25),
      torso: limb(material, 20),
      legs: [limb(dark, 8), limb(dark, 8)],
      arms: [0, 1].map(() => ({ upper: limb(material, 7), forearm: limb(material, 7), hand: ball(material, 9) })),
    });
  }
  const clubGeometry = new THREE.LatheGeometry([
    new THREE.Vector2(5, -35), new THREE.Vector2(6, -29), new THREE.Vector2(3, -27),
    new THREE.Vector2(3, -5), new THREE.Vector2(6, 3), new THREE.Vector2(10, 16),
    new THREE.Vector2(11, 25), new THREE.Vector2(8, 34), new THREE.Vector2(3, 37),
  ], 16);
  const clubs = [];
  function world(pose, point, height) {
    const angle = pose[2] * Math.PI / 180;
    return new THREE.Vector3(
      pose[0] + point[0] * Math.cos(angle) - point[1] * Math.sin(angle),
      height,
      pose[1] + point[0] * Math.sin(angle) + point[1] * Math.cos(angle),
    );
  }
  function update(frame) {
    for (const figure of frame.figures) {
      const model = figures.get(figure.name);
      const pose = figure.pose;
      if (model.role !== figure.role) {
        model.role = figure.role;
        const context = model.labelCanvas.getContext("2d");
        context.clearRect(0, 0, model.labelCanvas.width, model.labelCanvas.height);
        context.font = "bold 42px sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.lineWidth = 6;
        context.strokeStyle = "white";
        context.strokeText(figure.role, 256, 48, 500);
        context.fillStyle = "#222";
        context.fillText(figure.role, 256, 48, 500);
        model.labelTexture.needsUpdate = true;
      }
      model.label.position.copy(world(pose, [0, 0], 235));
      model.head.position.copy(world(pose, [0, 0], 190));
      segment(model.torso, world(pose, [0, 0], 85), world(pose, [0, 0], 160));
      for (let index = 0; index < 2; index++) {
        const side = index ? -1 : 1;
        segment(model.legs[index], world(pose, [side * 12, 0], 85), world(pose, [side * 19, 0], 5));
        const arm = figure.arms[index];
        const shoulder = world(pose, [side * 42, 0], 150);
        const elbow = world(pose, arm.elbow, 115);
        const hand = world(pose, arm.hand, 115 + Math.sin(arm.lift * Math.PI / 4) * 40);
        segment(model.arms[index].upper, shoulder, elbow);
        segment(model.arms[index].forearm, elbow, hand);
        model.arms[index].hand.position.copy(hand);
      }
    }
    frame.clubs.forEach((club, index) => {
      if (!clubs[index]) {
        clubs[index] = new THREE.Mesh(clubGeometry, white);
        scene.add(clubs[index]);
      }
      const mesh = clubs[index];
      mesh.visible = true;
      mesh.position.set(club.x, club.height, club.y);
      const heading = club.heading * Math.PI / 180;
      const axis = new THREE.Vector3(Math.sin(heading) * Math.cos(club.spin), Math.sin(club.spin), -Math.cos(heading) * Math.cos(club.spin));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    });
    for (let index = frame.clubs.length; index < clubs.length; index++) clubs[index].visible = false;
    renderer.render(scene, camera);
  }
  function resize() {
    const width = renderer.domElement.clientWidth;
    const height = renderer.domElement.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  }
  new ResizeObserver(resize).observe(renderer.domElement);
  return { canvas: renderer.domElement, update, resize };
}

document.querySelectorAll(".juggle-anim[data-animation]").forEach(init);