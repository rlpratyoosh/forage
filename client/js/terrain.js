export class TerrainLayer {
    constructor() {
        this.tileSize = 512;
        this.patternCanvas = this.createTerrainTile(this.tileSize);
        this.terrainPattern = null;
    }

    createTerrainTile(size) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#1b2b1e';
        ctx.fillRect(0, 0, size, size);

        let seed = 1337;
        const nextRand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        for (let i = 0; i < 42; i++) {
            const cx = nextRand() * size;
            const cy = nextRand() * size;
            const radius = 36 + nextRand() * 90;
            const warm = nextRand() > 0.45;
            const color = warm ? 'rgba(42, 66, 44, 0.22)' : 'rgba(18, 32, 22, 0.28)';

            for (let ox = -1; ox <= 1; ox++) {
                for (let oy = -1; oy <= 1; oy++) {
                    const px = cx + ox * size;
                    const py = cy + oy * size;
                    const grad = ctx.createRadialGradient(px, py, 2, px, py, radius);
                    grad.addColorStop(0, color);
                    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.arc(px, py, radius, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        for (let i = 0; i < 480; i++) {
            const x = nextRand() * size;
            const y = nextRand() * size;
            const r = 0.8 + nextRand() * 2.2;
            const light = nextRand() > 0.5;
            ctx.fillStyle = light ? 'rgba(92, 134, 88, 0.09)' : 'rgba(10, 18, 12, 0.14)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = 'rgba(116, 158, 112, 0.055)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 65; i++) {
            const x = nextRand() * size;
            const y = nextRand() * size;
            const angle = -Math.PI * 0.5 + (nextRand() - 0.5) * 0.9;
            const len = 4 + nextRand() * 7;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(
                x + Math.cos(angle) * len * 0.6,
                y + Math.sin(angle) * len * 0.6 - 2,
                x + Math.cos(angle) * len,
                y + Math.sin(angle) * len
            );
            ctx.stroke();
        }

        return canvas;
    }

    drawOcean(ctx, viewWidth, viewHeight, timeSec) {
        const bgGrad = ctx.createRadialGradient(
            viewWidth * 0.5,
            viewHeight * 0.45,
            40,
            viewWidth * 0.5,
            viewHeight * 0.5,
            Math.max(viewWidth, viewHeight) * 0.85
        );
        bgGrad.addColorStop(0, '#0d222e');
        bgGrad.addColorStop(1, '#061118');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, viewWidth, viewHeight);

        const waveOffset = Math.sin(timeSec * 0.55) * 14;
        ctx.strokeStyle = 'rgba(72, 168, 192, 0.035)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let y = 40; y < viewHeight; y += 72) {
            ctx.moveTo(0, y + waveOffset);
            for (let x = 0; x <= viewWidth; x += 120) {
                const dy = Math.sin(x * 0.008 + timeSec * 0.7 + y * 0.03) * 8;
                ctx.lineTo(x, y + dy);
            }
        }
        ctx.stroke();
    }

    drawLandmass(ctx, camera, viewWidth, viewHeight, mapSize, ownTerritoryRect, showGrid, timeSec) {
        if (!this.terrainPattern) {
            this.terrainPattern = ctx.createPattern(this.patternCanvas, 'repeat');
        }

        const coastPad = 88;
        const cornerRadius = 110;
        const tidePulse = Math.sin(timeSec * 1.4) * 6;

        ctx.save();
        ctx.strokeStyle = 'rgba(56, 178, 196, 0.12)';
        ctx.lineWidth = 34 + tidePulse;
        this.roundedRectPath(ctx, -coastPad - 22, -coastPad - 22, mapSize + (coastPad + 22) * 2, mapSize + (coastPad + 22) * 2, cornerRadius + 24);
        ctx.stroke();

        ctx.fillStyle = '#c4ae82';
        this.roundedRectPath(ctx, -coastPad, -coastPad, mapSize + coastPad * 2, mapSize + coastPad * 2, cornerRadius);
        ctx.fill();

        ctx.fillStyle = '#8b7b58';
        this.roundedRectPath(ctx, -coastPad + 14, -coastPad + 14, mapSize + (coastPad - 14) * 2, mapSize + (coastPad - 14) * 2, cornerRadius - 12);
        ctx.fill();

        ctx.fillStyle = '#253828';
        this.roundedRectPath(ctx, -coastPad + 26, -coastPad + 26, mapSize + (coastPad - 26) * 2, mapSize + (coastPad - 26) * 2, cornerRadius - 22);
        ctx.fill();

        this.roundedRectPath(ctx, -coastPad + 30, -coastPad + 30, mapSize + (coastPad - 30) * 2, mapSize + (coastPad - 30) * 2, cornerRadius - 26);
        ctx.clip();

        const viewLeft = Math.max(-coastPad, camera.x);
        const viewTop = Math.max(-coastPad, camera.y);
        const viewRight = Math.min(mapSize + coastPad, camera.x + viewWidth / camera.zoom);
        const viewBottom = Math.min(mapSize + coastPad, camera.y + viewHeight / camera.zoom);

        if (viewRight > viewLeft && viewBottom > viewTop) {
            ctx.fillStyle = this.terrainPattern;
            ctx.fillRect(viewLeft, viewTop, viewRight - viewLeft, viewBottom - viewTop);
        }

        if (ownTerritoryRect) {
            ctx.fillStyle = 'rgba(244, 185, 66, 0.025)';
            ctx.fillRect(ownTerritoryRect.x, ownTerritoryRect.y, ownTerritoryRect.w, ownTerritoryRect.h);
            ctx.strokeStyle = 'rgba(244, 185, 66, 0.22)';
            ctx.lineWidth = Math.max(1.5, 2 / camera.zoom);
            ctx.setLineDash([18, 12]);
            ctx.strokeRect(ownTerritoryRect.x, ownTerritoryRect.y, ownTerritoryRect.w, ownTerritoryRect.h);
            ctx.setLineDash([]);
        }

        if (showGrid && camera.zoom > 0.14) {
            const chunkSize = 1024;
            const startCol = Math.max(0, Math.floor(viewLeft / chunkSize) * chunkSize);
            const endCol = Math.min(mapSize, Math.ceil(viewRight / chunkSize) * chunkSize);
            const startRow = Math.max(0, Math.floor(viewTop / chunkSize) * chunkSize);
            const endRow = Math.min(mapSize, Math.ceil(viewBottom / chunkSize) * chunkSize);

            ctx.strokeStyle = 'rgba(205, 232, 210, 0.055)';
            ctx.lineWidth = 1 / camera.zoom;
            ctx.beginPath();
            for (let x = startCol; x <= endCol; x += chunkSize) {
                ctx.moveTo(x, startRow);
                ctx.lineTo(x, endRow);
            }
            for (let y = startRow; y <= endRow; y += chunkSize) {
                ctx.moveTo(startCol, y);
                ctx.lineTo(endCol, y);
            }
            ctx.stroke();

            if (camera.zoom >= 0.45) {
                const tickLen = 14;
                ctx.strokeStyle = 'rgba(205, 232, 210, 0.14)';
                ctx.beginPath();
                for (let x = startCol; x <= endCol; x += chunkSize) {
                    for (let y = startRow; y <= endRow; y += chunkSize) {
                        ctx.moveTo(x - tickLen, y);
                        ctx.lineTo(x + tickLen, y);
                        ctx.moveTo(x, y - tickLen);
                        ctx.lineTo(x, y + tickLen);
                    }
                }
                ctx.stroke();
            }
        }

        ctx.strokeStyle = 'rgba(218, 224, 192, 0.14)';
        ctx.lineWidth = Math.max(1.5, 2 / camera.zoom);
        ctx.strokeRect(0, 0, mapSize, mapSize);
        ctx.restore();
    }

    roundedRectPath(ctx, x, y, w, h, r) {
        const radius = Math.min(r, w * 0.5, h * 0.5);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
    }
}
