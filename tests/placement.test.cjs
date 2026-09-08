// Run: node tests/placement.test.cjs <path-to-three-r128.cjs>
// Uses the same Three.js version as index.html; no renderer or DOM required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const THREE = require(path.resolve(process.argv[2]));

function eventTarget() {
  const handlers = {};
  return {
    addEventListener(type, callback) { (handlers[type] ||= []).push(callback); },
    removeEventListener() {},
    emit(type, event) { (handlers[type] || []).forEach(callback => callback(event)); }
  };
}
const window = Object.assign(eventTarget(), { innerWidth: 400, innerHeight: 800, MJM: {} });
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/main.js'), 'utf8'), {
  window, THREE, performance
});
const MJM = window.MJM;
MJM.soundEngine = { initContext() {}, playClack() {} };
MJM.tileFactory = {
  sizeX: 2.4, sizeY: 3.2, sizeZ: 1.6,
  createTileMesh() {
    const group = new THREE.Group();
    group.userData.isMahjong = true;
    group.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 1.6), new THREE.MeshBasicMaterial()));
    return group;
  }
};

function setup() {
  MJM.GameState = {
    activeTool: 'place', isPhysicsRunning: false, selectedTileId: 'wan_1',
    inventory: { wan_1: 544 }, placedTiles: [], undoStack: [],
    currentPose: 'flat', rotationYSteps: 0, heightOffset: 0
  };
  const app = Object.create(MJM.GameApp.prototype);
  app.scene = new THREE.Scene();
  app.camera = new THREE.PerspectiveCamera(45, 0.5, 0.1, 2000);
  app.camera.position.set(0, 1000, 0);
  app.camera.lookAt(0, 0, 0);
  app.mouse = new THREE.Vector2();
  app.raycaster = new THREE.Raycaster();
  app.ghostMesh = new THREE.Object3D();
  app.scene.add(app.ghostMesh);
  const tableMesh = new THREE.Mesh(new THREE.BoxGeometry(100, 1, 100), new THREE.MeshBasicMaterial());
  tableMesh.position.y = -0.5;
  app.table = { tableMesh };
  app.scene.add(tableMesh);
  app.renderer = { domElement: eventTarget() };
  app.ui = { isMobile: () => true, isDockExpanded: () => false, updateInventoryUI() {}, showToast() {} };
  app.physics = { createTileBody: (x, y, z) => ({ x, y, z }) };
  app.initInteractions();
  return app;
}
function pointer(app, type, id = 1, extra = {}) {
  app.renderer.domElement.emit(type, {
    pointerId: id, pointerType: 'touch', isPrimary: id === 1,
    clientX: 200, clientY: 400, button: 0, ...extra
  });
}
function tap(app) { pointer(app, 'pointerdown'); pointer(app, 'pointerup'); }
function assertSeparated(app) {
  const tiles = MJM.GameState.placedTiles;
  for (let i = 0; i < tiles.length; i++) {
    const a = tiles[i];
    const da = app.getTileDimensions(a.pose, a.rotSteps);
    for (let j = i + 1; j < tiles.length; j++) {
      const b = tiles[j];
      const db = app.getTileDimensions(b.pose, b.rotSteps);
      assert.ok(['x', 'y', 'z'].some(axis =>
        Math.abs(a.mesh.position[axis] - b.mesh.position[axis]) >=
        da['half' + axis.toUpperCase()] + db['half' + axis.toUpperCase()] - 1e-8
      ), `tiles ${i} and ${j} intersect`);
    }
    assert.equal(a.body.y, a.mesh.position.y);
  }
}

// Every event runs before any render: newly added meshes must be raycast at their real position.
let app = setup();
for (let i = 0; i < 100; i++) tap(app);
assert.equal(MJM.GameState.placedTiles.length, 100);
assert.equal(MJM.GameState.inventory.wan_1, 444);
assert.equal(MJM.GameState.undoStack.length, 100);
assertSeparated(app);
assert.ok(Math.abs(app.ghostMesh.position.y - 160.8) < 1e-7);
for (let i = 0; i < 20; i++) {
  app.updateGhostPlacement();
  assert.ok(Math.abs(app.ghostMesh.position.y - 160.8) < 1e-7, 'stationary preview must stay stable');
}

// Deliberately stale preview inside a tall stack; mixed poses and rotations must all be cleared.
for (let i = 0; i < 32; i++) {
  MJM.GameState.currentPose = ['flat', 'back', 'standing', 'side'][i % 4];
  MJM.GameState.rotationYSteps = Math.floor(i / 4) % 4;
  app.ghostMesh.position.set(0, 0, 0);
  app.placeTileAtGhost();
}
assert.equal(MJM.GameState.placedTiles.length, 132);
assertSeparated(app);

app = setup();
pointer(app, 'pointerdown');
pointer(app, 'pointerdown', 2);
pointer(app, 'pointerup', 2);
pointer(app, 'pointerup');
assert.equal(MJM.GameState.placedTiles.length, 0, 'pinch must not place a tile');
for (const cancellation of ['pointercancel', 'lostpointercapture']) {
  pointer(app, 'pointerdown');
  pointer(app, cancellation);
  pointer(app, 'pointerup');
}
pointer(app, 'pointerdown');
pointer(app, 'pointermove', 1, { clientX: 220 });
pointer(app, 'pointerup');
assert.equal(MJM.GameState.placedTiles.length, 0, 'cancelled gestures and drags must not place');
tap(app);
pointer(app, 'pointerup');
assert.equal(MJM.GameState.placedTiles.length, 1, 'next valid tap works; duplicate up is ignored');
console.log('PASS: rapid taps, stable preview, deep stacks, all poses/rotations, body alignment, inventory, multitouch and cancellation');
