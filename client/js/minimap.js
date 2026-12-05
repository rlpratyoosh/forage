export class Minimap {
    constructor(canvas, onNavigate) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.offscreen = document.createElement('canvas');
        this.offCtx = this.offscreen.getContext('2d');
        this.imageData = null;
        this.dragging = false;
        this.lastUpdateMs = 0;

        const navigateFromEvent = (e) => {
            const rect = this.canvas.getBoundingClientRect();
            const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
            onNavigate(nx, ny);
        };

        this.canvas.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            this.dragging = true;
            this.canvas.setPointerCapture(e.pointerId);
            navigateFromEvent(e);
        });

        this.canvas.addEventListener('pointermove', (e) => {
            if (!this.dragging) return;
            e.stopPropagation();
            navigateFromEvent(e);
        });

        const stopDrag = (e) => {
            if (!this.dragging) return;
            this.dragging = false;
            if (this.canvas.hasPointerCapture(e.pointerId)) {
                this.canvas.releasePointerCapture(e.pointerId);
            }
        };
        this.canvas.addEventListener('pointerup', stopDrag);
        this.canvas.addEventListener('pointercancel', stopDrag);
    }

    draw(wasmMemory, client, camera, viewWidth, viewHeight, nowMs) {
        const side = client.get_map_width_chunks();
        const mapSize = client.get_map_width_pixels();
        if (side === 0 || mapSize <= 0) {
            return;
        }

        if (nowMs - this.lastUpdateMs > 180) {
            client.update_minimap();
            this.lastUpdateMs = nowMs;
        }

        const len = client.minimap_len();
        if (len > 0) {
            if (this.offscreen.width !== side || this.offscreen.height !== side) {
                this.offscreen.width = side;
                this.offscreen.height = side;
                this.imageData = this.offCtx.createImageData(side, side);
            }
            const bytes = new Uint8ClampedArray(wasmMemory.buffer, client.minimap_ptr(), len);
            this.imageData.data.set(bytes);
            this.offCtx.putImageData(this.imageData, 0, 0);
        }

        const w = this.canvas.width;
        const h = this.canvas.height;
        const ctx = this.ctx;

        ctx.clearRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = false;
        if (this.imageData) {
            ctx.drawImage(this.offscreen, 0, 0, w, h);
        }

        const homeX = (client.get_initial_cam_x() / mapSize) * w;
        const homeY = (client.get_initial_cam_y() / mapSize) * h;
        ctx.fillStyle = '#f4b942';
        ctx.beginPath();
        ctx.arc(homeX, homeY, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 185, 66, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(homeX, homeY, 6.5, 0, Math.PI * 2);
        ctx.stroke();

        const vx = (camera.x / mapSize) * w;
        const vy = (camera.y / mapSize) * h;
        const vw = Math.max(4, ((viewWidth / camera.zoom) / mapSize) * w);
        const vh = Math.max(4, ((viewHeight / camera.zoom) / mapSize) * h);

        ctx.fillStyle = 'rgba(236, 243, 238, 0.12)';
        ctx.fillRect(vx, vy, vw, vh);
        ctx.strokeStyle = 'rgba(236, 243, 238, 0.85)';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(vx, vy, vw, vh);
    }
}
