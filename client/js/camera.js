export class CameraController {
    constructor() {
        this.x = 0;
        this.y = 0;
        this.zoom = 1.0;
        this.targetX = 0;
        this.targetY = 0;
        this.targetZoom = 1.0;
        this.initialized = false;
        this.minZoom = 0.05;
        this.maxZoom = 14.0;
    }

    snapTo(centerX, centerY, zoom, viewWidth, viewHeight) {
        this.zoom = clamp(zoom, this.minZoom, this.maxZoom);
        this.targetZoom = this.zoom;
        this.x = centerX - viewWidth / (2 * this.zoom);
        this.y = centerY - viewHeight / (2 * this.zoom);
        this.targetX = this.x;
        this.targetY = this.y;
        this.initialized = true;
    }

    flyTo(centerX, centerY, zoom, viewWidth, viewHeight) {
        const nextZoom = clamp(zoom ?? this.targetZoom, this.minZoom, this.maxZoom);
        this.targetZoom = nextZoom;
        this.targetX = centerX - viewWidth / (2 * nextZoom);
        this.targetY = centerY - viewHeight / (2 * nextZoom);
    }

    panByScreen(dx, dy) {
        const worldDx = dx / this.zoom;
        const worldDy = dy / this.zoom;
        this.targetX -= worldDx;
        this.targetY -= worldDy;
        this.x -= worldDx;
        this.y -= worldDy;
    }

    zoomAtScreen(factor, screenX, screenY) {
        const prevTargetZoom = this.targetZoom;
        const nextTargetZoom = clamp(prevTargetZoom * factor, this.minZoom, this.maxZoom);
        if (nextTargetZoom === prevTargetZoom) {
            return;
        }
        const worldAnchorX = this.targetX + screenX / prevTargetZoom;
        const worldAnchorY = this.targetY + screenY / prevTargetZoom;
        this.targetZoom = nextTargetZoom;
        this.targetX = worldAnchorX - screenX / nextTargetZoom;
        this.targetY = worldAnchorY - screenY / nextTargetZoom;
    }

    update(dt, keys, mapSize, viewWidth, viewHeight) {
        if (!this.initialized) {
            return;
        }

        const panSpeed = (780 * dt) / this.zoom;
        let moveX = 0;
        let moveY = 0;
        if (keys['ArrowLeft'] || keys['a'] || keys['A']) moveX -= 1;
        if (keys['ArrowRight'] || keys['d'] || keys['D']) moveX += 1;
        if (keys['ArrowUp'] || keys['w'] || keys['W']) moveY -= 1;
        if (keys['ArrowDown'] || keys['s'] || keys['S']) moveY += 1;

        if (moveX !== 0 || moveY !== 0) {
            const norm = Math.hypot(moveX, moveY);
            this.targetX += (moveX / norm) * panSpeed;
            this.targetY += (moveY / norm) * panSpeed;
        }

        if (mapSize > 0) {
            const margin = Math.max(256, (viewWidth / this.targetZoom) * 0.25);
            const maxW = mapSize + margin - viewWidth / this.targetZoom;
            const maxH = mapSize + margin - viewHeight / this.targetZoom;
            this.targetX = clamp(this.targetX, -margin, Math.max(-margin, maxW));
            this.targetY = clamp(this.targetY, -margin, Math.max(-margin, maxH));
        }

        const smooth = 1 - Math.exp(-14 * dt);
        this.x += (this.targetX - this.x) * smooth;
        this.y += (this.targetY - this.y) * smooth;
        this.zoom += (this.targetZoom - this.zoom) * smooth;
    }

    screenToWorld(screenX, screenY) {
        return {
            x: this.x + screenX / this.zoom,
            y: this.y + screenY / this.zoom,
        };
    }

    getCenterWorld(viewWidth, viewHeight) {
        return {
            x: this.x + viewWidth / (2 * this.zoom),
            y: this.y + viewHeight / (2 * this.zoom),
        };
    }
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
