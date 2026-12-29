const scene = new THREE.Scene();
scene.background = new THREE.Color("#0b1020");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setClearColor("#0b1020");

const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
const target = new THREE.Vector3(0, 0, 0);
const orbit = { theta: 0.72, phi: 1.08, radius: 8.5 };

const geometry = new THREE.PlaneGeometry(8, 5, 48, 32);
geometry.rotateX(-Math.PI / 2);
const positions = geometry.attributes.position;
const colors = new Float32Array(positions.count * 3);
geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
const material = new THREE.MeshBasicMaterial({
  vertexColors: true,
  wireframe: true,
  side: THREE.DoubleSide,
});
const surface = new THREE.Mesh(geometry, material);
scene.add(surface);

function render() {
  renderer.render(scene, camera);
}

function updateSurface() {
  const color = new THREE.Color();
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const y =
      parameters.amplitude *
      Math.sin(x * parameters.frequency + parameters.phase) *
      Math.cos(z * parameters.frequency * 0.65 + parameters.phase * 0.5);
    positions.setY(index, y);
    color.setHSL(0.54 - y * 0.035, 0.78, 0.42 + y * 0.045);
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  positions.needsUpdate = true;
  geometry.attributes.color.needsUpdate = true;
  geometry.computeVertexNormals();
  render();
}

function setCamera() {
  camera.position.setFromSphericalCoords(orbit.radius, orbit.phi, orbit.theta);
  camera.position.add(target);
  camera.lookAt(target);
  render();
}

function publishCamera() {
  self.postMessage({
    type: "camera",
    camera: {
      position: camera.position.toArray(),
      target: target.toArray(),
    },
  });
}

function syncOrbitFromCamera() {
  const offset = camera.position.clone().sub(target);
  orbit.radius = Math.max(2.5, Math.min(20, offset.length()));
  orbit.theta = Math.atan2(offset.x, offset.z);
  orbit.phi = Math.max(
    0.15,
    Math.min(Math.PI - 0.15, Math.acos(offset.y / orbit.radius)),
  );
}

function resetView(publish = true) {
  target.set(0, 0, 0);
  orbit.theta = 0.72;
  orbit.phi = 1.08;
  orbit.radius = 8.5;
  setCamera();
  if (publish) publishCamera();
}

const pointers = new Map();
function distanceBetween(points) {
  const [first, second] = points;
  return Math.hypot(first.x - second.x, first.y - second.y);
}

self.onParametersChanged = updateSurface;
self.onResize = ({ width, height }) => {
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
  render();
};
self.onCameraChanged = (value) => {
  camera.position.fromArray(value.position);
  target.fromArray(value.target);
  syncOrbitFromCamera();
  camera.lookAt(target);
  render();
};
self.onResetView = () => resetView();
self.onInput = (input) => {
  if (input.name === "pointerdown") {
    pointers.set(input.pointerId, { x: input.x, y: input.y });
    return;
  }
  if (input.name === "pointerup" || input.name === "pointercancel") {
    pointers.delete(input.pointerId);
    return;
  }
  if (input.name === "wheel") {
    orbit.radius = Math.max(
      2.5,
      Math.min(20, orbit.radius * Math.exp(input.deltaY * 0.001)),
    );
    setCamera();
    publishCamera();
    return;
  }
  if (input.name !== "pointermove" || !pointers.has(input.pointerId)) return;

  const before = [...pointers.values()];
  const previous = pointers.get(input.pointerId);
  pointers.set(input.pointerId, { x: input.x, y: input.y });
  if (before.length === 1 && previous) {
    orbit.theta -= (input.x - previous.x) * Math.PI * 2;
    orbit.phi = Math.max(
      0.15,
      Math.min(Math.PI - 0.15, orbit.phi + (input.y - previous.y) * Math.PI),
    );
  } else if (before.length === 2) {
    const after = [...pointers.values()];
    const oldDistance = distanceBetween(before);
    const newDistance = distanceBetween(after);
    if (newDistance > 0) {
      orbit.radius = Math.max(
        2.5,
        Math.min(20, orbit.radius * (oldDistance / newDistance)),
      );
    }
  }
  setCamera();
  publishCamera();
};
self.onDispose = () => {
  geometry.dispose();
  material.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
};

resetView(false);
updateSurface();
