import init, { GameClient } from '../pkg/forage_client.js?v=2';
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

const ERROR_CODES = {
    NONE: 0,
    SERVER_FULL: 1,
    BAD_REQUEST: 2,
    INVALID_REQUEST: 3,
    ENGINE_FAILURE: 4,
    SERVER_FAILURE: 5,
    CONNECTION: 6,
    LINK_CLOSED: 7,
};

const ERROR_DETAILS = {
    [ERROR_CODES.SERVER_FULL]: {
        status: 'Server Full',
        title: 'Colony at Capacity',
        detail: 'All nests are currently occupied. Please try again once a slot opens up.',
    },
    [ERROR_CODES.BAD_REQUEST]: {
        status: 'Request Rejected',
        title: 'Request Rejected',
        detail: 'The server rejected that action for the current state or location.',
        joinDetail: 'The server rejected the request to join this colony.',
    },
    [ERROR_CODES.INVALID_REQUEST]: {
        status: 'Protocol Error',
        title: 'Invalid Request',
        detail: 'The server could not understand the last command sent by the client.',
        joinDetail: 'The server could not understand the join request. Try refreshing the page.',
    },
    [ERROR_CODES.ENGINE_FAILURE]: {
        status: 'Simulation Offline',
        title: 'Simulation Engine Offline',
        detail: 'The simulation engine stopped responding. Try reconnecting in a moment.',
    },
    [ERROR_CODES.SERVER_FAILURE]: {
        status: 'Server Error',
        title: 'Server Error',
        detail: 'The server encountered an internal error while preparing your territory.',
    },
    [ERROR_CODES.CONNECTION]: {
        status: 'Connection Error',
        title: 'Unable to Connect',
        detail: 'Could not reach the Forage server. Check that it is running and try again.',
    },
    [ERROR_CODES.LINK_CLOSED]: {
        status: 'Link Closed',
        title: 'Connection Closed',
        detail: 'The connection to the colony server was closed.',
        joinDetail: 'The server closed the connection before your nest was assigned.',
    },
};

const CONNECT_TIMEOUT_MS = 15000;

async function boot() {
    const loader = document.getElementById('loading');
    const loaderLabel = document.getElementById('loading-label');
    const loaderDetail = document.getElementById('loading-detail');
    const loaderMeta = document.getElementById('loading-meta');
    const loaderRetryBtn = document.getElementById('loading-retry-btn');

    const errorToast = document.getElementById('error-toast');
    const toastTitle = document.getElementById('toast-title');
    const toastDetail = document.getElementById('toast-detail');
    const toastReconnectBtn = document.getElementById('toast-reconnect-btn');
    const toastDismissBtn = document.getElementById('toast-dismiss-btn');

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

    let toastTimerId = null;

    function hideToast() {
        if (toastTimerId !== null) {
            clearTimeout(toastTimerId);
            toastTimerId = null;
        }
        errorToast.hidden = true;
    }

    function showToast({ tone = 'error', title, detail, showReconnect = false, autoHideMs = 0 }) {
        if (toastTimerId !== null) {
            clearTimeout(toastTimerId);
            toastTimerId = null;
        }
        errorToast.dataset.tone = tone;
        toastTitle.textContent = title;
        toastDetail.textContent = detail;
        toastReconnectBtn.hidden = !showReconnect;
        errorToast.hidden = false;
        if (autoHideMs > 0) {
            toastTimerId = window.setTimeout(() => {
                errorToast.hidden = true;
                toastTimerId = null;
            }, autoHideMs);
        }
    }

    function showLoaderError({ title, detail, meta = '', actionLabel = 'Try Again', onAction = null }) {
        loader.classList.remove('is-hidden');
        loader.classList.add('is-error');
        loaderLabel.textContent = title;
        loaderDetail.textContent = detail;
        loaderDetail.hidden = !detail;
        if (meta) {
            loaderMeta.textContent = meta;
            loaderMeta.hidden = false;
        } else {
            loaderMeta.hidden = true;
        }
        loaderRetryBtn.textContent = actionLabel;
        loaderRetryBtn.hidden = !onAction;
        loaderRetryBtn.onclick = onAction;
    }

    function showLoaderPending(label = 'Synchronizing World', detail = '') {
        loader.classList.remove('is-hidden', 'is-error');
        loaderLabel.textContent = label;
        loaderDetail.textContent = detail;
        loaderDetail.hidden = !detail;
        loaderMeta.hidden = true;
        loaderRetryBtn.hidden = true;
        loaderRetryBtn.onclick = null;
    }

    toastDismissBtn.addEventListener('click', hideToast);

    let wasm;
    try {
        wasm = await init({
            module_or_path: new URL('../pkg/forage_client_bg.wasm?v=2', import.meta.url),
        });
    } catch (err) {
        console.error('WASM initialization failed:', err);
        statusText.textContent = 'Engine Unavailable';
        statusDot.dataset.tone = 'error';
        showLoaderError({
            title: 'Engine Unavailable',
            detail: 'Failed to load the WebAssembly simulation client. Refresh the page to try again.',
            actionLabel: 'Reload Page',
            onAction: () => window.location.reload(),
        });
        return;
    }

    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
        statusText.textContent = 'Renderer Unavailable';
        statusDot.dataset.tone = 'error';
        showLoaderError({
            title: 'Renderer Unavailable',
            detail: 'Could not initialize the 2D canvas context in this browser.',
            actionLabel: 'Reload Page',
            onAction: () => window.location.reload(),
        });
        return;
    }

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

    let client = null;
    let lastConnectionCode = -1;
    let lastErrorCode = -1;
    let lastNoticeSeq = 0;
    let loaderHidden = false;
    let needsCameraSnap = true;
    let fatalUiError = false;
    let connectStartedMs = performance.now();
    let connectTimedOut = false;
    let rafId = null;

    function createClient() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/join`;
        return new GameClient(wsUrl);
    }

    function disposeClient() {
        if (!client) return;
        try {
            client.free();
        } catch (err) {
            console.warn('Failed to release client:', err);
        }
        client = null;
    }

    function formatCloseMeta(errCode, closeCode) {
        if (errCode !== ERROR_CODES.LINK_CLOSED && errCode !== ERROR_CODES.CONNECTION) {
            return '';
        }
        if (!closeCode || closeCode === 1000) return '';
        return `Close code ${closeCode}`;
    }

    function handleFatalClientError(errCode, closeCode = 0) {
        const copy = ERROR_DETAILS[errCode] ?? ERROR_DETAILS[ERROR_CODES.CONNECTION];
        const meta = formatCloseMeta(errCode, closeCode);
        statusText.textContent = copy.status;
        statusDot.dataset.tone = 'error';
        colonyBadge.hidden = true;
        reconnectBtn.hidden = false;

        if (!camera.initialized) {
            const detail = copy.joinDetail ?? copy.detail;
            showLoaderError({
                title: copy.title,
                detail,
                meta,
                actionLabel: 'Try Again',
                onAction: reconnect,
            });
        } else {
            const detail = meta ? `${copy.detail} (${meta})` : copy.detail;
            showToast({
                tone: 'error',
                title: copy.title,
                detail,
                showReconnect: true,
            });
        }
    }

    function startConnection() {
        connectStartedMs = performance.now();
        connectTimedOut = false;
        needsCameraSnap = true;
        lastConnectionCode = -1;
        lastErrorCode = -1;
        lastNoticeSeq = 0;
        fatalUiError = false;
        hideToast();
        reconnectBtn.hidden = true;
        colonyBadge.hidden = true;
        statusText.textContent = CONNECTION_LABELS[0].text;
        statusDot.dataset.tone = CONNECTION_LABELS[0].tone;

        if (!camera.initialized) {
            showLoaderPending('Synchronizing World', 'Connecting to colony...');
        }

        try {
            client = createClient();
        } catch (err) {
            console.error('Failed to open WebSocket client:', err);
            handleFatalClientError(ERROR_CODES.CONNECTION, 0);
        }
    }

    function reconnect() {
        disposeClient();
        startConnection();
        if (rafId === null) {
            prevTimeMs = performance.now();
            rafId = requestAnimationFrame(loop);
        }
    }

    const minimap = new Minimap(document.getElementById('minimap-canvas'), (nx, ny) => {
        if (!client) return;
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
        if (!client || !client.is_ready()) return;
        camera.flyTo(
            client.get_initial_cam_x(),
            client.get_initial_cam_y(),
            Math.max(camera.targetZoom, 0.85),
            viewWidth,
            viewHeight
        );
    }

    let lastOfflineNoticeMs = 0;

    function dropFoodAtScreen(clientX, clientY) {
        if (!camera.initialized || !client) return;
        if (client.connection_state() !== 2) {
            const now = performance.now();
            if (now - lastOfflineNoticeMs > 1500) {
                lastOfflineNoticeMs = now;
                showToast({
                    tone: 'warn',
                    title: 'Not Connected',
                    detail: 'Reconnect to the server to drop food.',
                    showReconnect: true,
                    autoHideMs: 3000,
                });
            }
            return;
        }
        const worldPos = camera.screenToWorld(clientX, clientY);
        const mapSize = client.get_map_width_pixels();
        if (worldPos.x < 0 || worldPos.y < 0 || worldPos.x >= mapSize || worldPos.y >= mapSize) {
            return;
        }
        const sent = client.spawn_food(worldPos.x, worldPos.y, appState.foodYield);
        if (!sent) return;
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

    reconnectBtn.addEventListener('click', reconnect);
    toastReconnectBtn.addEventListener('click', reconnect);

    window.addEventListener('beforeunload', disposeClient);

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
    startConnection();

    let prevTimeMs = performance.now();
    let fpsAccumulator = 0;
    let fpsFrames = 0;
    let lastHudUpdateMs = 0;

    function loop(nowMs) {
        if (fatalUiError) {
            rafId = null;
            return;
        }

        try {
            const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevTimeMs) / 1000));
            prevTimeMs = nowMs;

            if (client) {
                const connCode = client.connection_state();
                const errCode = client.error_code();
                const noticeSeq = client.notice_seq();

                if (connCode < 2 && !connectTimedOut && nowMs - connectStartedMs > CONNECT_TIMEOUT_MS) {
                    connectTimedOut = true;
                    disposeClient();
                    statusText.textContent = 'Connection Timed Out';
                    statusDot.dataset.tone = 'error';
                    reconnectBtn.hidden = false;
                    if (!camera.initialized) {
                        showLoaderError({
                            title: 'Connection Timed Out',
                            detail: 'The server took too long to assign a nest. Check your connection and try again.',
                            actionLabel: 'Try Again',
                            onAction: reconnect,
                        });
                    } else {
                        showToast({
                            tone: 'error',
                            title: 'Connection Timed Out',
                            detail: 'The server took too long to respond.',
                            showReconnect: true,
                        });
                    }
                } else {
                    if (connCode !== lastConnectionCode || errCode !== lastErrorCode) {
                        lastConnectionCode = connCode;
                        lastErrorCode = errCode;

                        if (connCode >= 3 || errCode !== ERROR_CODES.NONE) {
                            const effectiveErr =
                                errCode !== ERROR_CODES.NONE
                                    ? errCode
                                    : connCode === 3
                                        ? ERROR_CODES.LINK_CLOSED
                                        : ERROR_CODES.CONNECTION;
                            handleFatalClientError(effectiveErr, client.close_code());
                        } else {
                            const info = CONNECTION_LABELS[connCode] ?? CONNECTION_LABELS[0];
                            statusText.textContent = info.text;
                            statusDot.dataset.tone = info.tone;
                            reconnectBtn.hidden = true;
                            if (connCode === 1 && !camera.initialized) {
                                loaderDetail.textContent = 'Waiting for territory snapshot...';
                                loaderDetail.hidden = false;
                            }
                            if (connCode === 2) {
                                colonyBadge.textContent = `Nest #${client.get_nest_idx() + 1}`;
                                colonyBadge.hidden = false;
                                hideToast();
                            }
                        }
                    }

                    if (noticeSeq !== lastNoticeSeq) {
                        lastNoticeSeq = noticeSeq;
                        const noticeCode = client.notice_code();
                        const copy = ERROR_DETAILS[noticeCode] ?? ERROR_DETAILS[ERROR_CODES.BAD_REQUEST];
                        showToast({
                            tone: 'warn',
                            title: copy.title,
                            detail: copy.detail,
                            autoHideMs: 4500,
                        });
                    }

                    if (client.is_ready() && connCode === 2 && (needsCameraSnap || !camera.initialized)) {
                        camera.snapTo(
                            client.get_initial_cam_x(),
                            client.get_initial_cam_y(),
                            0.9,
                            viewWidth,
                            viewHeight
                        );
                        needsCameraSnap = false;
                        loaderHidden = true;
                        loader.classList.add('is-hidden');
                    } else if (client.is_ready() && connCode === 2 && !loaderHidden) {
                        loaderHidden = true;
                        loader.classList.add('is-hidden');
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
                }
            }

            rafId = requestAnimationFrame(loop);
        } catch (err) {
            console.error('Fatal client error:', err);
            fatalUiError = true;
            rafId = null;
            disposeClient();
            statusText.textContent = 'Client Error';
            statusDot.dataset.tone = 'error';
            reconnectBtn.hidden = false;
            if (!camera.initialized) {
                showLoaderError({
                    title: 'Unexpected Error',
                    detail: 'The client hit an unexpected error while rendering the world.',
                    actionLabel: 'Reload Page',
                    onAction: () => window.location.reload(),
                });
            } else {
                showToast({
                    tone: 'error',
                    title: 'Unexpected Error',
                    detail: 'The renderer stopped after an unexpected error. Refresh to continue.',
                    showReconnect: false,
                });
            }
        }
    }

    rafId = requestAnimationFrame(loop);
}

boot();
