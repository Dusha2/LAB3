import { CONFIG } from "./config.js";

export class GpsVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    this.maxTrailLength = 60;
    this.analyticalTrail = [];
    this.numericalTrail = [];

    this.satellites = [];
    this.latestAnalytical = null;
    this.latestNumerical = null;

    this.options = {
      showCircles: true,
      showTrails: true,
      zoomToObject: false,
    };

    this.padding = { top: 24, right: 24, bottom: 44, left: 52 };

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  setOptions(partial) {
    Object.assign(this.options, partial);
    this.render();
  }

  clearTrails() {
    this.analyticalTrail = [];
    this.numericalTrail = [];
    this.render();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(320, Math.min(parent.clientWidth, 720));

    this.cssWidth = size;
    this.cssHeight = size;

    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  update({ satellites, analytical, numerical }) {
    this.satellites = satellites;
    this.latestAnalytical = analytical;
    this.latestNumerical = numerical;

    if (analytical && analytical.valid) {
      this.analyticalTrail.push({ x: analytical.x, y: analytical.y });
      if (this.analyticalTrail.length > this.maxTrailLength) {
        this.analyticalTrail.shift();
      }
    }

    if (numerical) {
      this.numericalTrail.push({ x: numerical.x, y: numerical.y });
      if (this.numericalTrail.length > this.maxTrailLength) {
        this.numericalTrail.shift();
      }
    }

    this.render();
  }

  _getViewport() {
    if (!this.options.zoomToObject || !this.latestNumerical) {
      return {
        xMin: 0,
        xMax: CONFIG.ZONE_SIZE_KM,
        yMin: 0,
        yMax: CONFIG.ZONE_SIZE_KM,
        gridStep: 10,
      };
    }

    const halfSpan = 5;
    const cx = this.latestNumerical.x;
    const cy = this.latestNumerical.y;

    return {
      xMin: cx - halfSpan,
      xMax: cx + halfSpan,
      yMin: cy - halfSpan,
      yMax: cy + halfSpan,
      gridStep: 1,
    };
  }

  render() {
    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    if (!w || !h) return;

    const { top, right, bottom, left } = this.padding;
    const plotW = w - left - right;
    const plotH = h - top - bottom;
    const vp = this._getViewport();

    const toPxX = (x) => left + ((x - vp.xMin) / (vp.xMax - vp.xMin)) * plotW;
    const toPxY = (y) =>
      top + plotH - ((y - vp.yMin) / (vp.yMax - vp.yMin)) * plotH;
    const scalePxPerKm = plotW / (vp.xMax - vp.xMin);

    ctx.fillStyle = "#0d1320";
    ctx.fillRect(0, 0, w, h);

    this._drawGrid(ctx, vp, left, top, plotW, plotH, toPxX, toPxY);

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, plotW, plotH);
    ctx.clip();

    if (this.options.showCircles) {
      this._drawDistanceCircles(ctx, toPxX, toPxY, scalePxPerKm);
    }

    if (this.options.showTrails) {
      this._drawTrail(
        ctx,
        this.analyticalTrail,
        "248, 113, 113",
        toPxX,
        toPxY,
        3.2,
      );
      this._drawTrail(
        ctx,
        this.numericalTrail,
        "45, 212, 191",
        toPxX,
        toPxY,
        3.6,
      );
    }

    this._drawSatellites(ctx, toPxX, toPxY);

    if (this.latestAnalytical?.valid && this.latestNumerical) {
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.moveTo(
        toPxX(this.latestAnalytical.x),
        toPxY(this.latestAnalytical.y),
      );
      ctx.lineTo(toPxX(this.latestNumerical.x), toPxY(this.latestNumerical.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.latestAnalytical?.valid) {
      this._drawAnalyticalMarker(
        ctx,
        toPxX(this.latestAnalytical.x),
        toPxY(this.latestAnalytical.y),
      );
    }

    if (this.latestNumerical) {
      this._drawNumericalMarker(
        ctx,
        toPxX(this.latestNumerical.x),
        toPxY(this.latestNumerical.y),
      );
    }

    ctx.restore();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left, top, plotW, plotH);
  }

  _drawGrid(ctx, vp, left, top, plotW, plotH, toPxX, toPxY) {
    const step = vp.gridStep;
    const startX = Math.ceil(vp.xMin / step) * step;
    const startY = Math.ceil(vp.yMin / step) * step;

    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";

    for (let x = startX; x <= vp.xMax + 1e-6; x += step) {
      const px = toPxX(x);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.moveTo(px, top);
      ctx.lineTo(px, top + plotH);
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(
        step >= 10 ? x.toFixed(0) : x.toFixed(1),
        px,
        top + plotH + 16,
      );
    }

    for (let y = startY; y <= vp.yMax + 1e-6; y += step) {
      const py = toPxY(y);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.moveTo(left, py);
      ctx.lineTo(left + plotW, py);
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(step >= 10 ? y.toFixed(0) : y.toFixed(1), left - 8, py);
    }

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("X, км", left + plotW / 2, top + plotH + 34);

    ctx.save();
    ctx.translate(15, top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("Y, км", 0, 0);
    ctx.restore();
  }

  _drawDistanceCircles(ctx, toPxX, toPxY, scalePxPerKm) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = "rgba(250, 204, 21, 0.22)";
    ctx.lineWidth = 1.2;

    for (const sat of this.satellites) {
      const cx = toPxX(sat.x);
      const cy = toPxY(sat.y);
      const rPx = sat.distanceKm * scalePxPerKm;

      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTrail(ctx, points, rgb, toPxX, toPxY, maxRadius) {
    const len = points.length;
    if (len < 2) return;

    for (let i = 1; i < len; i += 1) {
      const distKm = Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
      );
      if (distKm > 5) continue;

      const progress = i / len;
      const alpha = 0.05 + progress * 0.45;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.moveTo(toPxX(points[i - 1].x), toPxY(points[i - 1].y));
      ctx.lineTo(toPxX(points[i].x), toPxY(points[i].y));
      ctx.stroke();
    }

    for (let i = 0; i < len - 1; i += 1) {
      const progress = (i + 1) / len;
      const alpha = 0.08 + progress * 0.6;
      const radius = 1.4 + progress * (maxRadius - 1.4);

      ctx.beginPath();
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.arc(toPxX(points[i].x), toPxY(points[i].y), radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSatellites(ctx, toPxX, toPxY) {
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    this.satellites.forEach((sat, index) => {
      const px = toPxX(sat.x);
      const py = toPxY(sat.y);
      const size = 8;

      ctx.beginPath();
      ctx.moveTo(px, py - size);
      ctx.lineTo(px + size * 0.85, py + size * 0.75);
      ctx.lineTo(px - size * 0.85, py + size * 0.75);
      ctx.closePath();
      ctx.fillStyle = "#facc15";
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#fde047";
      ctx.fillText(`S${index + 1} (${sat.id.slice(0, 4)})`, px + 10, py - 2);
    });
  }

  _drawAnalyticalMarker(ctx, px, py) {
    const r = 6;
    ctx.save();
    ctx.strokeStyle = "#f87171";
    ctx.fillStyle = "rgba(248, 113, 113, 0.25)";
    ctx.lineWidth = 2;

    ctx.fillRect(px - r, py - r, r * 2, r * 2);
    ctx.strokeRect(px - r, py - r, r * 2, r * 2);

    ctx.beginPath();
    ctx.moveTo(px - r, py - r);
    ctx.lineTo(px + r, py + r);
    ctx.moveTo(px + r, py - r);
    ctx.lineTo(px - r, py + r);
    ctx.stroke();
    ctx.restore();
  }

  _drawNumericalMarker(ctx, px, py) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = "#2dd4bf";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}
