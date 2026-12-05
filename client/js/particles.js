export class ParticleSystem {
    constructor() {
        this.ripples = [];
        this.spores = [];
        this.motes = [];
        this.maxMotes = 42;
    }

    emitFoodBurst(worldX, worldY, quantity) {
        const scale = 0.7 + (quantity / 254) * 0.9;
        this.ripples.push({
            x: worldX,
            y: worldY,
            radius: 6,
            maxRadius: 56 * scale,
            life: 0,
            duration: 0.65,
        });

        const count = 8 + Math.floor((quantity / 254) * 10);
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
            const speed = (28 + Math.random() * 68) * scale;
            this.spores.push({
                x: worldX,
                y: worldY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                size: 1.8 + Math.random() * 2.8,
                life: 0,
                duration: 0.45 + Math.random() * 0.35,
                hue: Math.random() > 0.35 ? '#7ef79c' : '#f4d36b',
            });
        }
    }

    update(dt, viewRect) {
        for (let i = this.ripples.length - 1; i >= 0; i--) {
            const r = this.ripples[i];
            r.life += dt;
            if (r.life >= r.duration) {
                this.ripples.splice(i, 1);
            }
        }

        for (let i = this.spores.length - 1; i >= 0; i--) {
            const s = this.spores[i];
            s.life += dt;
            if (s.life >= s.duration) {
                this.spores.splice(i, 1);
                continue;
            }
            const drag = Math.exp(-4.5 * dt);
            s.vx *= drag;
            s.vy *= drag;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
        }

        if (viewRect) {
            while (this.motes.length < this.maxMotes) {
                this.motes.push({
                    x: viewRect.x + Math.random() * viewRect.w,
                    y: viewRect.y + Math.random() * viewRect.h,
                    vx: (Math.random() - 0.5) * 10,
                    vy: -6 - Math.random() * 12,
                    phase: Math.random() * Math.PI * 2,
                    size: 1.1 + Math.random() * 1.9,
                    life: Math.random() * 4,
                    duration: 4 + Math.random() * 5,
                });
            }

            for (let i = this.motes.length - 1; i >= 0; i--) {
                const m = this.motes[i];
                m.life += dt;
                m.x += (m.vx + Math.sin(m.life * 1.8 + m.phase) * 5) * dt;
                m.y += m.vy * dt;
                const out =
                    m.life >= m.duration ||
                    m.x < viewRect.x - 100 ||
                    m.x > viewRect.x + viewRect.w + 100 ||
                    m.y < viewRect.y - 100 ||
                    m.y > viewRect.y + viewRect.h + 100;
                if (out) {
                    this.motes.splice(i, 1);
                }
            }
        }
    }

    draw(ctx, zoom) {
        const invZoom = Math.min(2.2, 1 / Math.max(0.25, zoom));

        for (const m of this.motes) {
            const p = m.life / m.duration;
            const alpha = Math.sin(p * Math.PI) * 0.32;
            ctx.fillStyle = `rgba(148, 248, 198, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.size * invZoom, 0, Math.PI * 2);
            ctx.fill();
        }

        for (const r of this.ripples) {
            const t = r.life / r.duration;
            const ease = 1 - Math.pow(1 - t, 3);
            const radius = r.radius + (r.maxRadius - r.radius) * ease;
            const alpha = (1 - t) * 0.72;
            ctx.strokeStyle = `rgba(126, 247, 156, ${alpha.toFixed(3)})`;
            ctx.lineWidth = (2.4 * (1 - t * 0.6)) * invZoom;
            ctx.beginPath();
            ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
            ctx.stroke();
        }

        for (const s of this.spores) {
            const t = s.life / s.duration;
            const alpha = 1 - t * t;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = s.hue;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size * (1 - t * 0.4) * invZoom, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }
}
