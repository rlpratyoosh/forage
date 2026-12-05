import init, { GameClient } from '../pkg/forage_client.js';
import { CameraController } from './camera.js';
import { WorldRenderer } from './worldRenderer.js';
import { ParticleSystem } from './particles.js';
import { Minimap } from './minimap.js';

const CONNECTION_LABELS = [
    { text: 'Connecting to Colony...', tone: 'pending' },
    { text: 'Synchronizing Territory...', tone: 'pending' },
    { text: 'Colony Live', tone: 'live' },
    { text: 'Link Closed', tone: 'error' },
    { text: 'Connection Error', tone: 'error' },
];

async function boot() {
    const loader = document.getElementById('loading');
    const loaderLabel = document.getElementById('loading-label');
    const statusDot = document.getElementById('status-dot');
    const statusText = document.getElementById('status-text');
    const colonyBadge = document.getElementById('colony-badge');
    const reconnectBtn = document.getElementById('reconnect-btn');

    const metricAnts = document.getElementById('metric-ants');
    const metricFood = document.getElementById('metric-food');
    const metricTick = document.getElementById('metric-tick');
    const metricFps = document.getElementById('metric-fps');
    const zoomReadout = document.getElementById('zoom-readout');

    const foodSlider = document.getElementById('food-amount');
    const foodLabel = document.getElementById('food-amount-label');
    const presetButtons = document.querySelectorAll('[data-yield]');
    const toolPanBtn = document.getElementById('tool-pan');
    const toolForageBtn = document.getElementById('tool-forage');
    const toggleTrailsBtn = document.getElementById('toggle-trails');
    const toggleGridBtn = document.getElementById('toggle-grid');
    const toggleZenBtn = document.getElementById('toggle-zen');
    const homeBtn = document.getElementById('home-btn');
    const zoomInBtn = document.getElementById('zoom-in');
    const zoomOutBtn = document.getElementById('zoom-out');
    const uiLayer = document.getElementById('ui-layer');
    const zenRestoreBtn = document.getElementById('zen-restore');

    let wasm;
    try {
        wasm = await init();
    } catch (err) {
        console.error('WASM initialization failed:', err);
        loaderLabel.textContent = 'WebAssembly module unavailable';
        loader.classList.add('is-error');
        statusText.textContent = 'Engine Unavailable';
        statusDot.dataset.tone = 'error';
        return;
    }

    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d', { alpha: false });

    let viewWidth = window.innerWidth;
    let viewHeight = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resizeCanvas() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        viewWidth = window.innerWidth;
        viewHeight = window.innerHeight;
        canvas.width = Math.floor(viewWidth * dpr);
        canvas.height = Math.floor(viewHeight * dpr);
    }
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const camera = new CameraController();
    const renderer = new WorldRenderer();
    const particles = new ParticleSystem();
    const keys = {};

    const appState = {
        toolMode: 'pan',
        foodYield: parseInt(foodSlider.value, 10),
        showTrails: true,
        showGrid: true,
        zenMode: false,
        hoverWorld: null,
    };

    function createClient() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/join`;
        return new GameClient(wsUrl);
    }

    let client = createClient();
    let lastConnectionCode = -1;
    let loaderHidden = false;

    const minimap = new Minimap(document.getElementById('minimap-canvas'), (nx, ny) => {
        const mapSize = client.get_map_width_pixels();
        if (mapSize <= 0) return;
        camera.flyTo(nx * mapSize, ny * mapSize, camera.targetZoom, viewWidth, viewHeight);
    });

    function setToolMode(mode) {
        appState.toolMode = mode;
        toolPanBtn.classList.toggle('is-active', mode === 'pan');
        toolForageBtn.classList.toggle('is-active', mode === 'forage');
        canvas.dataset.tool = mode;
    }

    function setFoodYield(val) {
        const even = Math.max(2, Math.min(254, Math.round(val / 2) * 2));
        appState.foodYield = even;
        foodSlider.value = String(even);
        foodLabel.textContent = String(even);
        presetButtons.forEach((btn) => {
            btn.classList.toggle('is-active', parseInt(btn.dataset.yield, 10) === even);
        });
    }

    function toggleZen(force) {
        appState.zenMode = force ?? !appState.zenMode;
        uiLayer.classList.toggle('is-zen', appState.zenMode);
        zenRestoreBtn.classList.toggle('is-visible', appState.zenMode);
    }

    function flyHome() {
        if (!client.is_ready()) return;
        camera.flyTo(
            client.get_initial_cam_x(),
            client.get_initial_cam_y(),
            Math.max(camera.targetZoom, 0.85),
            viewWidth,
            viewHeight
        );
    }

    function dropFoodAtScreen(clientX, clientY) {
        if (!camera.initialized) return;
        const worldPos = camera.screenToWorld(clientX, clientY);
        const mapSize = client.get_map_width_pixels();
        if (worldPos.x < 0 || worldPos.y < 0 || worldPos.x >= mapSize || worldPos.y >= mapSize) {
            return;
        }
        client.spawn_food(worldPos.x, worldPos.y, appState.foodYield);
        const cellX = Math.floor(worldPos.x / 32) * 32 + 16;
        const cellY = Math.floor(worldPos.y / 32) * 32 + 16;
        particles.emitFoodBurst(cellX, cellY, appState.foodYield);
    }

    toolPanBtn.addEventListener('click', () => setToolMode('pan'));
    toolForageBtn.addEventListener('click', () => setToolMode('forage'));

    toggleTrailsBtn.addEventListener('click', () => {
        appState.showTrails = !appState.showTrails;
        toggleTrailsBtn.classList.toggle('is-active', appState.showTrails);
    });

    toggleGridBtn.addEventListener('click', () => {
        appState.showGrid = !appState.showGrid;
        toggleGridBtn.classList.toggle('is-active', appState.showGrid);
    });

    toggleZenBtn.addEventListener('click', () => toggleZen(true));
    zenRestoreBtn.addEventListener('click', () => toggleZen(false));
    homeBtn.addEventListener('click', flyHome);

    zoomInBtn.addEventListener('click', () => {
        camera.zoomAtScreen(1.35, viewWidth * 0.5, viewHeight * 0.5);
    });
    zoomOutBtn.addEventListener('click', () => {
        camera.zoomAtScreen(1 / 1.35, viewWidth * 0.5, viewHeight * 0.5);
    });

    foodSlider.addEventListener('input', (e) => setFoodYield(parseInt(e.target.value, 10)));
    presetButtons.forEach((btn) => {
        btn.addEventListener('click', () => setFoodYield(parseInt(btn.dataset.yield, 10)));
    });

    reconnectBtn.addEventListener('click', () => {
        reconnectBtn.hidden = true;
        colonyBadge.hidden = true;
        camera.initialized = false;
        client.free();
        client = createClient();
        lastConnectionCode = -1;
    });

    let isPanning = false;
    let isPaintingFood = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let lastPaintedCell = '';

    canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
    });

    canvas.addEventListener('pointerdown', (e) => {
        if (e.button === 2) {
            dropFoodAtScreen(e.clientX, e.clientY);
            isPaintingFood = true;
            canvas.setPointerCapture(e.pointerId);
            return;
        }

        if (e.button === 0) {
            if (appState.toolMode === 'forage' && !e.shiftKey) {
                isPaintingFood = true;
                lastPaintedCell = '';
                dropFoodAtScreen(e.clientX, e.clientY);
                canvas.setPointerCapture(e.pointerId);
                return;
            }
            isPanning = true;
            lastPointerX = e.clientX;
            lastPointerY = e.clientY;
            canvas.classList.add('is-grabbing');
            canvas.setPointerCapture(e.pointerId);
        }
    });

    canvas.addEventListener('pointermove', (e) => {
        if (camera.initialized) {
            appState.hoverWorld = camera.screenToWorld(e.clientX, e.clientY);
        }

        if (isPanning) {
            const dx = e.clientX - lastPointerX;
            const dy = e.clientY - lastPointerY;
            lastPointerX = e.clientX;
            lastPointerY = e.clientY;
            camera.panByScreen(dx, dy);
            return;
        }

        if (isPaintingFood && camera.initialized) {
            const worldPos = camera.screenToWorld(e.clientX, e.clientY);
            const cellKey = `${Math.floor(worldPos.x / 32)},${Math.floor(worldPos.y / 32)}`;
            if (cellKey !== lastPaintedCell) {
                lastPaintedCell = cellKey;
                dropFoodAtScreen(e.clientX, e.clientY);
            }
        }
    });

    const endPointer = (e) => {
        if (isPanning) {
            isPanning = false;
            canvas.classList.remove('is-grabbing');
        }
        if (isPaintingFood) {
            isPaintingFood = false;
            lastPaintedCell = '';
        }
        if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
        }
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', () => {
        appState.hoverWorld = null;
    });

    canvas.addEventListener(
        'wheel',
        (e) => {
            e.preventDefault();
            const intensity = Math.min(0.28, Math.abs(e.deltaY) * 0.0014);
            const factor = e.deltaY < 0 ? 1 + intensity : 1 / (1 + intensity);
            camera.zoomAtScreen(factor, e.clientX, e.clientY);
        },
        { passive: false }
    );

    window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
            return;
        }
        keys[e.key] = true;
        if (e.code === 'Space') {
            e.preventDefault();
            flyHome();
        } else if (e.key === '1') {
            setToolMode('pan');
        } else if (e.key === '2') {
            setToolMode('forage');
        } else if (e.key === 't' || e.key === 'T') {
            toggleTrailsBtn.click();
        } else if (e.key === 'g' || e.key === 'G') {
            toggleGridBtn.click();
        } else if (e.key === 'h' || e.key === 'H') {
            toggleZen();
        }
    });

    window.addEventListener('keyup', (e) => {
        keys[e.key] = false;
    });

    setFoodYield(appState.foodYield);
    setToolMode('pan');

    let prevTimeMs = performance.now();
    let fpsAccumulator = 0;
    let fpsFrames = 0;
    let lastHudUpdateMs = 0;

    function loop(nowMs) {
        const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevTimeMs) / 1000));
        prevTimeMs = nowMs;

        const connCode = client.connection_state();
        if (connCode !== lastConnectionCode) {
            lastConnectionCode = connCode;
            const info = CONNECTION_LABELS[connCode] ?? CONNECTION_LABELS[0];
            statusText.textContent = info.text;
            statusDot.dataset.tone = info.tone;
            reconnectBtn.hidden = connCode < 3;
            if (connCode === 2) {
                colonyBadge.textContent = `Nest #${client.get_nest_idx() + 1}`;
                colonyBadge.hidden = false;
            }
        }

        if (!camera.initialized && client.is_ready()) {
            camera.snapTo(
                client.get_initial_cam_x(),
                client.get_initial_cam_y(),
                0.9,
                viewWidth,
                viewHeight
            );
            if (!loaderHidden) {
                loaderHidden = true;
                loader.classList.add('is-hidden');
            }
        }

        const mapSize = client.get_map_width_pixels();
        camera.update(dt, keys, mapSize, viewWidth, viewHeight);

        if (camera.initialized) {
            const vpWidth = viewWidth / camera.zoom;
            const vpHeight = viewHeight / camera.zoom;
            client.update_render_state(camera.x, camera.y, vpWidth, vpHeight);
            particles.update(dt, { x: camera.x, y: camera.y, w: vpWidth, h: vpHeight });
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderer.render(
            ctx,
            wasm.memory,
            client,
            camera,
            viewWidth,
            viewHeight,
            appState,
            particles,
            nowMs / 1000
        );

        minimap.draw(wasm.memory, client, camera, viewWidth, viewHeight, nowMs);

        fpsAccumulator += dt;
        fpsFrames += 1;
        if (nowMs - lastHudUpdateMs > 160) {
            const fps = fpsAccumulator > 0 ? Math.round(fpsFrames / fpsAccumulator) : 60;
            fpsAccumulator = 0;
            fpsFrames = 0;
            lastHudUpdateMs = nowMs;

            metricAnts.textContent = client.get_visible_ants().toLocaleString();
            metricFood.textContent = client.get_visible_food().toLocaleString();
            metricTick.textContent = Number(client.get_tick_count()).toLocaleString();
            metricFps.textContent = String(fps);
            zoomReadout.textContent = `${Math.round(camera.zoom * 100)}%`;
        }

        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
}

boot();
