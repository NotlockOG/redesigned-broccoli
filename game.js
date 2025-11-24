// Game Configuration
const CONFIG = {
    CHUNK_SIZE: 100,
    CHUNK_LOAD_DISTANCE: 3,
    PLAYER_SPEED: 25,
    EXIT_DISTANCE_THRESHOLD: 15,
    GAME_DURATION: 900000,
    MOVEMENT_SPEED: 0.15,
    LOOK_SPEED: 0.003,
    GRAIN_INTENSITY: 0.08
};

let gameState = {
    isRunning: false,
    startTime: 0,
    elapsedTime: 0,
    playerPos: { x: 0, y: 0, z: 0 },
    exitPos: { x: 2000, y: 0, z: 2000 },
    foundExit: false,
    seed: 12345
};

let scene, camera, renderer;
let terrain = {};
let grainCanvas, grainCtx;
let controls = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    look: { x: 0, y: 0 }
};

const Perlin = {
    p: [],
    init(seed) {
        this.p = [];
        for (let i = 0; i < 256; i++) {
            this.p[i] = (seed * (i + 1)) % 256;
        }
        this.p = this.p.concat(this.p);
    },

    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); },

    lerp(t, a, b) { return a + t * (b - a); },

    grad(hash, x, y, z) {
        const h = hash & 15;
        const u = h < 8 ? x : y;
        const v = h < 8 ? y : z;
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
    },

    noise(x, y, z) {
        const xi = Math.floor(x) & 255;
        const yi = Math.floor(y) & 255;
        const zi = Math.floor(z) & 255;
        const xf = x - Math.floor(x);
        const yf = y - Math.floor(y);
        const zf = z - Math.floor(z);
        const u = this.fade(xf);
        const v = this.fade(yf);
        const w = this.fade(zf);
        const aa = this.p[this.p[xi] + yi] + zi;
        const ab = this.p[this.p[xi] + yi + 1] + zi;
        const ba = this.p[this.p[xi + 1] + yi] + zi;
        const bb = this.p[this.p[xi + 1] + yi + 1] + zi;
        const aaa = this.p[aa];
        const aab = this.p[aa + 1];
        const aba = this.p[ab];
        const abb = this.p[ab + 1];
        const baa = this.p[ba];
        const bab = this.p[ba + 1];
        const bba = this.p[bb];
        const bbb = this.p[bb + 1];
        let x1 = this.lerp(u, this.grad(aaa, xf, yf, zf), this.grad(baa, xf - 1, yf, zf));
        let x2 = this.lerp(u, this.grad(aba, xf, yf - 1, zf), this.grad(bba, xf - 1, yf - 1, zf));
        let y1 = this.lerp(v, x1, x2);
        x1 = this.lerp(u, this.grad(aab, xf, yf, zf - 1), this.grad(bab, xf - 1, yf, zf - 1));
        x2 = this.lerp(u, this.grad(abb, xf, yf - 1, zf - 1), this.grad(bbb, xf - 1, yf - 1, zf - 1));
        let y2 = this.lerp(v, x1, x2);
        return this.lerp(w, y1, y2);
    }
};

function initThreeJS() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a1a);
    scene.fog = new THREE.Fog(0x1a1a1a, 150, 300);
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 1.6, 0);
    renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('canvas'), antialias: false });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.max(window.devicePixelRatio, 1));
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.4);
    directionalLight.position.set(50, 50, 50);
    scene.add(directionalLight);
    setupGrainEffect();
    Perlin.init(gameState.seed);
    updateChunks();
}

function setupGrainEffect() {
    grainCanvas = document.getElementById('graineOverlay');
    grainCanvas.width = window.innerWidth;
    grainCanvas.height = window.innerHeight;
    grainCtx = grainCanvas.getContext('2d');
    const imageData = grainCtx.createImageData(grainCanvas.width, grainCanvas.height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
        const noise = Math.random() * 255;
        data[i] = noise;
        data[i + 1] = noise;
        data[i + 2] = noise;
        data[i + 3] = 20;
    }
    grainCtx.putImageData(imageData, 0, 0);
}

function updateGrain() {
    const imageData = grainCtx.createImageData(grainCanvas.width, grainCanvas.height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
        const noise = Math.random() * 255;
        data[i] = noise;
        data[i + 1] = noise;
        data[i + 2] = noise;
        data[i + 3] = 20;
    }
    grainCtx.putImageData(imageData, 0, 0);
}

function generateChunk(chunkX, chunkZ) {
    const key = `${chunkX},${chunkZ}`;
    if (terrain[key]) return;
    const group = new THREE.Group();
    const chunkSize = CONFIG.CHUNK_SIZE;
    const floorGeometry = new THREE.PlaneGeometry(chunkSize, chunkSize, 20, 20);
    const floorMaterial = new THREE.MeshStandardMaterial({ color: 0xf5f5dc, roughness: 0.8, metalness: 0 });
    const positions = floorGeometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i) + chunkX * chunkSize;
        const z = positions.getZ(i) + chunkZ * chunkSize;
        const height = Perlin.noise(x * 0.01, z * 0.01, 0) * 0.5;
        positions.setY(i, height);
    }
    positions.needsUpdate = true;
    floorGeometry.computeVertexNormals();
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(chunkX * chunkSize, 0, chunkZ * chunkSize);
    group.add(floor);
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0xf5f5dc, roughness: 0.9, metalness: 0 });
    const northWall = new THREE.Mesh(new THREE.PlaneGeometry(chunkSize, 30), wallMaterial);
    northWall.position.set(chunkX * chunkSize, 15, chunkZ * chunkSize - chunkSize / 2);
    group.add(northWall);
    const southWall = new THREE.Mesh(new THREE.PlaneGeometry(chunkSize, 30), wallMaterial);
    southWall.rotation.y = Math.PI;
    southWall.position.set(chunkX * chunkSize, 15, chunkZ * chunkSize + chunkSize / 2);
    group.add(southWall);
    const eastWall = new THREE.Mesh(new THREE.PlaneGeometry(chunkSize, 30), wallMaterial);
    eastWall.rotation.y = Math.PI / 2;
    eastWall.position.set(chunkX * chunkSize + chunkSize / 2, 15, chunkZ * chunkSize);
    group.add(eastWall);
    const westWall = new THREE.Mesh(new THREE.PlaneGeometry(chunkSize, 30), wallMaterial);
    westWall.rotation.y = -Math.PI / 2;
    westWall.position.set(chunkX * chunkSize - chunkSize / 2, 15, chunkZ * chunkSize);
    group.add(westWall);
    const ceilingGeometry = new THREE.PlaneGeometry(chunkSize, chunkSize, 20, 20);
    const ceilingMaterial = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.8, metalness: 0 });
    const ceiling = new THREE.Mesh(ceilingGeometry, ceilingMaterial);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(chunkX * chunkSize, 30, chunkZ * chunkSize);
    group.add(ceiling);
    if (Math.random() > 0.7) {
        const light = new THREE.PointLight(0xffffff, 0.3);
        light.position.set(chunkX * chunkSize + Math.random() * chunkSize - chunkSize / 2, 28, chunkZ * chunkSize + Math.random() * chunkSize - chunkSize / 2);
        group.add(light);
    }
    scene.add(group);
    terrain[key] = group;
}

function updateChunks() {
    const chunkX = Math.round(gameState.playerPos.x / CONFIG.CHUNK_SIZE);
    const chunkZ = Math.round(gameState.playerPos.z / CONFIG.CHUNK_SIZE);
    for (let x = chunkX - CONFIG.CHUNK_LOAD_DISTANCE; x <= chunkX + CONFIG.CHUNK_LOAD_DISTANCE; x++) {
        for (let z = chunkZ - CONFIG.CHUNK_LOAD_DISTANCE; z <= chunkZ + CONFIG.CHUNK_LOAD_DISTANCE; z++) {
            generateChunk(x, z);
        }
    }
}

function updatePlayerMovement() {
    const moveVector = new THREE.Vector3();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    if (controls.forward) moveVector.add(forward);
    if (controls.backward) moveVector.sub(forward);
    if (controls.left) moveVector.sub(right);
    if (controls.right) moveVector.add(right);
    if (moveVector.length() > 0) {
        moveVector.normalize();
        moveVector.multiplyScalar(CONFIG.MOVEMENT_SPEED);
        camera.position.add(moveVector);
    }
    gameState.playerPos.x = camera.position.x;
    gameState.playerPos.y = camera.position.y;
    gameState.playerPos.z = camera.position.z;
    const distToExit = Math.sqrt(Math.pow(gameState.playerPos.x - gameState.exitPos.x, 2) + Math.pow(gameState.playerPos.z - gameState.exitPos.z, 2));
    if (distToExit < CONFIG.EXIT_DISTANCE_THRESHOLD && !gameState.foundExit) {
        gameState.foundExit = true;
        endGame();
    }
}

function updateCamera() {
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    euler.setFromQuaternion(camera.quaternion);
    euler.setFromVector3(new THREE.Vector3(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, euler.x - controls.look.y * CONFIG.LOOK_SPEED)), euler.y - controls.look.x * CONFIG.LOOK_SPEED, 0));
    camera.quaternion.setFromEuler(euler);
    controls.look.x = 0;
    controls.look.y = 0;
}

function updateHUD() {
    gameState.elapsedTime = Date.now() - gameState.startTime;
    const seconds = Math.floor(gameState.elapsedTime / 1000);
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    document.getElementById('timer').textContent = `TIME: ${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    document.getElementById('coordinates').textContent = `X: ${Math.round(gameState.playerPos.x)} Y: ${Math.round(gameState.playerPos.y)} Z: ${Math.round(gameState.playerPos.z)}`;
    const angle = Math.atan2(gameState.exitPos.z - gameState.playerPos.z, gameState.exitPos.x - gameState.playerPos.x);
    const cameraAngle = new THREE.Euler().setFromQuaternion(camera.quaternion).y;
    const needleAngle = angle - cameraAngle;
    document.getElementById('compass-needle').style.transform = `rotate(${needleAngle}rad)`;
}

function endGame() {
    gameState.isRunning = false;
    document.getElementById('exitMessage').style.display = 'block';
    setTimeout(() => {
        alert(`EXIT FOUND!\n\nTime elapsed: ${Math.floor(gameState.elapsedTime / 1000)} seconds\n\nReload the page to play again.`);
    }, 2000);
}

function animate() {
    requestAnimationFrame(animate);
    if (gameState.isRunning) {
        updatePlayerMovement();
        updateCamera();
        updateChunks();
        updateHUD();
        updateGrain();
    }
    renderer.render(scene, camera);
}

function startGame() {
    console.log('Start button clicked');
    document.getElementById('startScreen').style.display = 'none';
    gameState.isRunning = true;
    gameState.startTime = Date.now();
    document.getElementById('canvas').requestPointerLock = document.getElementById('canvas').requestPointerLock || document.getElementById('canvas').mozRequestPointerLock;
    document.getElementById('canvas').requestPointerLock();
}

document.addEventListener('DOMContentLoaded', function() {
    console.log('DOM loaded');
    document.getElementById('startBtn').addEventListener('click', startGame);
});

document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w') controls.forward = true;
    if (key === 's') controls.backward = true;
    if (key === 'a') controls.left = true;
    if (key === 'd') controls.right = true;
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w') controls.forward = false;
    if (key === 's') controls.backward = false;
    if (key === 'a') controls.left = false;
    if (key === 'd') controls.right = false;
});

document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === document.getElementById('canvas')) {
        controls.look.x += e.movementX;
        controls.look.y += e.movementY;
    }
});

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    grainCanvas.width = window.innerWidth;
    grainCanvas.height = window.innerHeight;
});

setTimeout(() => {
    console.log('Initializing Three.js');
    initThreeJS();
    animate();
}, 100);