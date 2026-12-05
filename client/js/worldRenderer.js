import { TerrainLayer } from './terrain.js';
import { drawAnts } from './antRenderer.js';

export class WorldRenderer {
    constructor() {
        this.terrain = new TerrainLayer();
        this.pheromoneCanvas = document.createElement('canvas');
        this.pheromoneCtx = this.pheromoneCanvas.getContext('2d');
        this.pheromoneImageData = null;
    }

    render(ctx, wasmMemory, client, camera, viewWidth, viewHeight, state, particles, timeSec) {
        this.terrain.drawOcean(ctx, viewWidth, viewHeight, timeSec);

        const mapSize = client.get_map_width_pixels();
        if (mapSize <= 0) {
            return;
        }

        const ownTerritoryRect = this.getOwnTerritoryRect(client);

        ctx.save();
        ctx.scale(camera.zoom, camera.zoom);
        ctx.translate(-camera.x, -camera.y);

        this.terrain.drawLandmass(
            ctx,
            camera,
            viewWidth,
            viewHeight,
            mapSize,
            ownTerritoryRect,
            state.showGrid,
            timeSec
        );

        if (state.showTrails) {
            this.drawPheromones(ctx, wasmMemory, client, camera.zoom);
        }

        const nestLen = client.nests_len();
        if (nestLen > 0) {
            const nestBuf = new Float32Array(wasmMemory.buffer, client.nests_ptr(), nestLen);
            this.drawNests(ctx, nestBuf, nestLen, camera.zoom, timeSec);
        }

        const foodLen = client.foods_len();
        if (foodLen > 0) {
            const foodBuf = new Float32Array(wasmMemory.buffer, client.foods_ptr(), foodLen);
            this.drawFoods(ctx, foodBuf, foodLen, camera.zoom, timeSec);
        }

        const antLen = client.ants_len();
        if (antLen > 0) {
            const antBuf = new Float32Array(wasmMemory.buffer, client.ants_ptr(), antLen);
            drawAnts(ctx, antBuf, antLen, camera.zoom, timeSec);
        }

        particles.draw(ctx, camera.zoom);

        if (state.hoverWorld && state.hoverWorld.x >= 0 && state.hoverWorld.y >= 0 && state.hoverWorld.x < mapSize && state.hoverWorld.y < mapSize) {
            this.drawPlacementReticle(ctx, state.hoverWorld, state.foodYield, state.toolMode, camera.zoom, timeSec);
        }

        ctx.restore();
    }

    getOwnTerritoryRect(client) {
        const mapChunks = client.get_map_width_chunks();
        const chunksPerPlayer = client.get_chunks_per_player();
        if (mapChunks === 0 || chunksPerPlayer === 0) {
            return null;
        }
        const territoryWidth = Math.round(Math.sqrt(chunksPerPlayer));
        const territoriesPerRow = Math.floor(mapChunks / territoryWidth);
        const nestIdx = client.get_nest_idx();
        const col = nestIdx % territoriesPerRow;
        const row = Math.floor(nestIdx / territoriesPerRow);
        const size = territoryWidth * 1024;
        return {
            x: col * size,
            y: row * size,
            w: size,
            h: size,
        };
    }

    drawPheromones(ctx, wasmMemory, client, zoom) {
        const w = client.pheromone_width();
        const h = client.pheromone_height();
        const len = client.pheromone_len();
        if (w === 0 || h === 0 || len === 0) {
            return;
        }

        if (this.pheromoneCanvas.width !== w || this.pheromoneCanvas.height !== h) {
            this.pheromoneCanvas.width = w;
            this.pheromoneCanvas.height = h;
            this.pheromoneImageData = this.pheromoneCtx.createImageData(w, h);
        }

        const bytes = new Uint8ClampedArray(wasmMemory.buffer, client.pheromone_ptr(), len);
        this.pheromoneImageData.data.set(bytes);
        this.pheromoneCtx.putImageData(this.pheromoneImageData, 0, 0);

        const wx = client.pheromone_world_x();
        const wy = client.pheromone_world_y();
        const ww = client.pheromone_world_w();
        const wh = client.pheromone_world_h();

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = zoom < 0.25 ? 0.95 : 0.78;
        ctx.drawImage(this.pheromoneCanvas, wx, wy, ww, wh);
        ctx.globalAlpha = 0.32;
        ctx.drawImage(this.pheromoneCanvas, wx, wy, ww, wh);
        ctx.restore();
    }

    drawNests(ctx, nestBuf, nestLen, zoom, timeSec) {
        const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.2);

        for (let i = 0; i < nestLen; i += 3) {
            const x = nestBuf[i];
            const y = nestBuf[i + 1];
            const isOwn = nestBuf[i + 2] > 0.5;

            const outerRadius = 74;
            const glowRadius = 115 + pulse * 14;

            const aura = ctx.createRadialGradient(x, y, 10, x, y, glowRadius);
            if (isOwn) {
                aura.addColorStop(0, `rgba(244, 185, 66, ${(0.38 + pulse * 0.14).toFixed(3)})`);
                aura.addColorStop(0.55, 'rgba(244, 185, 66, 0.12)');
                aura.addColorStop(1, 'rgba(244, 185, 66, 0)');
            } else {
                aura.addColorStop(0, `rgba(239, 100, 82, ${(0.30 + pulse * 0.1).toFixed(3)})`);
                aura.addColorStop(0.55, 'rgba(239, 100, 82, 0.09)');
                aura.addColorStop(1, 'rgba(239, 100, 82, 0)');
            }
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(x, y, glowRadius, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
            ctx.beginPath();
            ctx.arc(x + 4, y + 6, outerRadius, 0, Math.PI * 2);
            ctx.fill();

            const moundGrad = ctx.createRadialGradient(x - 10, y - 12, 14, x, y, outerRadius);
            if (isOwn) {
                moundGrad.addColorStop(0, '#6c4d38');
                moundGrad.addColorStop(0.65, '#4b3426');
                moundGrad.addColorStop(1, '#2c1e16');
            } else {
                moundGrad.addColorStop(0, '#5a3a35');
                moundGrad.addColorStop(0.65, '#3e2624');
                moundGrad.addColorStop(1, '#261716');
            }
            ctx.fillStyle = moundGrad;
            ctx.beginPath();
            ctx.arc(x, y, outerRadius, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = isOwn ? 'rgba(244, 195, 92, 0.25)' : 'rgba(239, 118, 100, 0.2)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, 52, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = '#150d0a';
            ctx.beginPath();
            ctx.arc(x, y, 27, 0, Math.PI * 2);
            ctx.fill();

            const hearth = ctx.createRadialGradient(x, y, 2, x, y, 24);
            if (isOwn) {
                hearth.addColorStop(0, `rgba(255, 224, 130, ${(0.82 + pulse * 0.18).toFixed(3)})`);
                hearth.addColorStop(0.55, 'rgba(244, 162, 54, 0.35)');
                hearth.addColorStop(1, 'rgba(20, 12, 8, 0)');
            } else {
                hearth.addColorStop(0, `rgba(255, 135, 112, ${(0.72 + pulse * 0.18).toFixed(3)})`);
                hearth.addColorStop(0.55, 'rgba(218, 70, 56, 0.3)');
                hearth.addColorStop(1, 'rgba(20, 12, 8, 0)');
            }
            ctx.fillStyle = hearth;
            ctx.beginPath();
            ctx.arc(x, y, 24, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = isOwn ? 'rgba(244, 185, 66, 0.85)' : 'rgba(239, 100, 82, 0.78)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(x, y, 28, 0, Math.PI * 2);
            ctx.stroke();

            if (zoom < 0.45) {
                const beaconRadius = Math.max(90, 18 / zoom);
                ctx.strokeStyle = isOwn ? `rgba(244, 185, 66, ${(0.45 + pulse * 0.35).toFixed(3)})` : 'rgba(239, 100, 82, 0.5)';
                ctx.lineWidth = 2.5 / zoom;
                ctx.beginPath();
                ctx.arc(x, y, beaconRadius, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
    }

    drawFoods(ctx, foodBuf, foodLen, zoom, timeSec) {
        const simple = zoom < 0.3;

        for (let i = 0; i < foodLen; i += 3) {
            const x = foodBuf[i];
            const y = foodBuf[i + 1];
            const norm = foodBuf[i + 2];

            const baseRadius = 11 + norm * 16;
            const pulse = 1 + Math.sin(timeSec * 2.4 + x * 0.02 + y * 0.03) * 0.04;
            const r = baseRadius * pulse;

            if (simple) {
                ctx.fillStyle = '#5ce07a';
                ctx.beginPath();
                ctx.arc(x, y, Math.max(r, 4 / zoom), 0, Math.PI * 2);
                ctx.fill();
                continue;
            }

            const halo = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 1.9);
            halo.addColorStop(0, `rgba(92, 224, 122, ${(0.22 + norm * 0.14).toFixed(3)})`);
            halo.addColorStop(1, 'rgba(92, 224, 122, 0)');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            ctx.beginPath();
            ctx.ellipse(x + 2, y + 3.5, r * 1.05, r * 0.85, 0, 0, Math.PI * 2);
            ctx.fill();

            const seedAngle = ((Math.floor(x) * 73 + Math.floor(y) * 179) & 255) * 0.0245;
            ctx.fillStyle = '#1d4d2c';
            for (let l = 0; l < 3; l++) {
                const la = seedAngle + l * 2.094;
                const lx = x + Math.cos(la) * r * 0.65;
                const ly = y + Math.sin(la) * r * 0.65;
                ctx.beginPath();
                ctx.ellipse(lx, ly, r * 0.55, r * 0.26, la, 0, Math.PI * 2);
                ctx.fill();
            }

            const lobes = norm > 0.5 ? 5 : 3;
            for (let k = 0; k < lobes; k++) {
                const a = seedAngle + (k / lobes) * Math.PI * 2;
                const dist = lobes === 1 ? 0 : r * 0.34;
                const bx = x + Math.cos(a) * dist;
                const by = y + Math.sin(a) * dist;
                const br = r * 0.58;

                const berryGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
                berryGrad.addColorStop(0, '#a6f7b5');
                berryGrad.addColorStop(0.55, '#3fd16a');
                berryGrad.addColorStop(1, '#1b7f3e');

                ctx.fillStyle = berryGrad;
                ctx.beginPath();
                ctx.arc(bx, by, br, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = 'rgba(240, 255, 244, 0.58)';
                ctx.beginPath();
                ctx.arc(bx - br * 0.28, by - br * 0.28, br * 0.22, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    drawPlacementReticle(ctx, worldPos, foodYield, toolMode, zoom, timeSec) {
        const cellX = Math.floor(worldPos.x / 32) * 32 + 16;
        const cellY = Math.floor(worldPos.y / 32) * 32 + 16;
        const norm = foodYield / 254;
        const radius = 12 + norm * 17;
        const pulse = 1 + Math.sin(timeSec * 4) * 0.06;
        const active = toolMode === 'forage';

        ctx.save();
        ctx.strokeStyle = active ? 'rgba(126, 247, 156, 0.8)' : 'rgba(205, 232, 210, 0.28)';
        ctx.lineWidth = Math.max(1.2, 1.8 / zoom);
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.arc(cellX, cellY, radius * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (active) {
            ctx.fillStyle = 'rgba(92, 224, 122, 0.12)';
            ctx.beginPath();
            ctx.arc(cellX, cellY, radius * pulse, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}
