export function drawAnts(ctx, antBuffer, antLen, zoom, timeSec) {
    if (antLen === 0) {
        return;
    }

    if (zoom < 0.35) {
        drawMicroAnts(ctx, antBuffer, antLen, zoom);
        return;
    }

    if (zoom < 1.15) {
        drawMidAnts(ctx, antBuffer, antLen, timeSec);
        return;
    }

    drawMacroAnts(ctx, antBuffer, antLen, timeSec);
}

function drawMicroAnts(ctx, antBuffer, antLen, zoom) {
    const radius = Math.max(3.5, 2.2 / zoom);

    ctx.fillStyle = 'rgba(24, 16, 12, 0.9)';
    ctx.beginPath();
    for (let i = 0; i < antLen; i += 6) {
        const x = antBuffer[i];
        const y = antBuffer[i + 1];
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = 'rgba(244, 185, 66, 0.72)';
    ctx.beginPath();
    const core = radius * 0.55;
    for (let i = 0; i < antLen; i += 6) {
        if (antBuffer[i + 5] > 0.08) {
            const x = antBuffer[i];
            const y = antBuffer[i + 1];
            ctx.moveTo(x + core, y);
            ctx.arc(x, y, core, 0, Math.PI * 2);
        }
    }
    ctx.fill();
}

function drawMidAnts(ctx, antBuffer, antLen, timeSec) {
    for (let i = 0; i < antLen; i += 6) {
        const x = antBuffer[i];
        const y = antBuffer[i + 1];
        const angle = antBuffer[i + 2];
        const phase = antBuffer[i + 3];
        const moving = antBuffer[i + 4];
        const trail = antBuffer[i + 5];

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.beginPath();
        ctx.ellipse(-0.5, 2.2, 7.2, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();

        const strideA = moving ? Math.sin(phase) * 2.2 : 0;
        const strideB = -strideA;

        ctx.strokeStyle = '#1b110c';
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(2.4, -1.6);
        ctx.lineTo(4.4 + strideA, -5.8);
        ctx.moveTo(0.2, -1.7);
        ctx.lineTo(0.2 + strideB, -6.4);
        ctx.moveTo(-2.1, -1.6);
        ctx.lineTo(-4.6 + strideA, -5.8);

        ctx.moveTo(2.4, 1.6);
        ctx.lineTo(4.4 + strideB, 5.8);
        ctx.moveTo(0.2, 1.7);
        ctx.lineTo(0.2 + strideA, 6.4);
        ctx.moveTo(-2.1, 1.6);
        ctx.lineTo(-4.6 + strideB, 5.8);
        ctx.stroke();

        const sweep = Math.sin(timeSec * 5.0 + phase * 0.35) * 0.9;
        ctx.strokeStyle = '#332016';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(6.4, -1.1);
        ctx.lineTo(10.2, -3.5 + sweep);
        ctx.moveTo(6.4, 1.1);
        ctx.lineTo(10.2, 3.5 + sweep);
        ctx.stroke();

        ctx.fillStyle = trail > 0.1 ? '#3a2417' : '#1c120d';
        ctx.beginPath();
        ctx.ellipse(-4.6, 0, 3.6, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#2b1b13';
        ctx.beginPath();
        ctx.ellipse(0.4, 0, 2.5, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1a100b';
        ctx.beginPath();
        ctx.ellipse(4.9, 0, 2.3, 1.9, 0, 0, Math.PI * 2);
        ctx.fill();

        if (trail > 0.16) {
            ctx.fillStyle = 'rgba(104, 240, 178, 0.78)';
            ctx.beginPath();
            ctx.arc(7.3, 0, 1.35, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = 'rgba(214, 168, 120, 0.28)';
            ctx.beginPath();
            ctx.ellipse(-4.4, -0.7, 1.6, 0.7, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}

function drawMacroAnts(ctx, antBuffer, antLen, timeSec) {
    for (let i = 0; i < antLen; i += 6) {
        const x = antBuffer[i];
        const y = antBuffer[i + 1];
        const angle = antBuffer[i + 2];
        const phase = antBuffer[i + 3];
        const moving = antBuffer[i + 4];
        const trail = antBuffer[i + 5];

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.beginPath();
        ctx.ellipse(-0.6, 2.8, 8.6, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();

        const swingA = moving ? Math.sin(phase) : 0;
        const swingB = -swingA;

        drawLegPair(ctx, 2.4, -1.6, 4.0, -4.4, 6.2, -6.8, swingA, -1);
        drawLegPair(ctx, 2.4, 1.6, 4.0, 4.4, 6.2, 6.8, swingB, 1);

        drawLegPair(ctx, 0.2, -1.8, 0.1, -4.9, -0.3, -7.6, swingB, -1);
        drawLegPair(ctx, 0.2, 1.8, 0.1, 4.9, -0.3, 7.6, swingA, 1);

        drawLegPair(ctx, -2.0, -1.6, -4.3, -4.6, -7.1, -6.9, swingA, -1);
        drawLegPair(ctx, -2.0, 1.6, -4.3, 4.6, -7.1, 6.9, swingB, 1);

        const antSweepL = Math.sin(timeSec * 5.2 + phase * 0.4) * 1.1;
        const antSweepR = Math.cos(timeSec * 4.8 + phase * 0.4) * 1.1;

        ctx.strokeStyle = '#3c2519';
        ctx.lineWidth = 0.95;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(6.3, -1.2);
        ctx.lineTo(8.5, -2.6 + antSweepL * 0.4);
        ctx.lineTo(11.3, -3.7 + antSweepL);
        ctx.moveTo(6.3, 1.2);
        ctx.lineTo(8.5, 2.6 + antSweepR * 0.4);
        ctx.lineTo(11.3, 3.7 + antSweepR);
        ctx.stroke();

        ctx.strokeStyle = '#5c3b28';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(6.8, -0.9);
        ctx.quadraticCurveTo(8.4, -1.1, 8.7, -0.3);
        ctx.moveTo(6.8, 0.9);
        ctx.quadraticCurveTo(8.4, 1.1, 8.7, 0.3);
        ctx.stroke();

        ctx.fillStyle = trail > 0.12 ? '#442818' : '#22150f';
        ctx.beginPath();
        ctx.ellipse(-4.9, 0, 4.1, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = trail > 0.12 ? 'rgba(92, 224, 160, 0.45)' : 'rgba(180, 130, 92, 0.25)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(-5.1, 0, 2.7, -0.8, 0.8);
        ctx.stroke();

        ctx.fillStyle = 'rgba(240, 200, 160, 0.22)';
        ctx.beginPath();
        ctx.ellipse(-4.7, -0.9, 2.2, 0.8, -0.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#180f0a';
        ctx.beginPath();
        ctx.arc(-1.8, 0, 0.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#311e14';
        ctx.beginPath();
        ctx.ellipse(0.5, 0, 2.6, 1.75, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(224, 178, 136, 0.2)';
        ctx.beginPath();
        ctx.ellipse(0.6, -0.5, 1.4, 0.55, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1e120c';
        ctx.beginPath();
        ctx.ellipse(4.9, 0, 2.45, 2.05, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#090604';
        ctx.beginPath();
        ctx.arc(5.4, -1.35, 0.55, 0, Math.PI * 2);
        ctx.arc(5.4, 1.35, 0.55, 0, Math.PI * 2);
        ctx.fill();

        if (trail > 0.16) {
            ctx.fillStyle = 'rgba(92, 240, 165, 0.88)';
            ctx.beginPath();
            ctx.arc(8.1, 0, 1.45, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(220, 255, 240, 0.8)';
            ctx.beginPath();
            ctx.arc(7.7, -0.4, 0.55, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}

function drawLegPair(ctx, rootX, rootY, kneeX, kneeY, footX, footY, swing, side) {
    const stride = swing * 2.2;
    const lift = Math.max(0, swing * side) * 0.5;
    ctx.strokeStyle = '#1c110b';
    ctx.lineWidth = 1.05;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.lineTo(kneeX + stride * 0.55, kneeY - lift * side);
    ctx.lineTo(footX + stride, footY);
    ctx.stroke();
}
