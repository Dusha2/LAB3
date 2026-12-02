const MIN_DETERMINANT = 1e-2;
const MIN_SIN_ANGLE = 0.05; 

export function solveAnalytical(satellites) {
  if (!satellites || satellites.length < 3) {
    return {
      x: null,
      y: null,
      valid: false,
      determinant: 0,
      reason: "Недостатньо супутників",
    };
  }

  const [s1, s2, s3] = satellites;
  const x1 = s1.x,
    y1 = s1.y,
    r1 = s1.distanceKm;
  const x2 = s2.x,
    y2 = s2.y,
    r2 = s2.distanceKm;
  const x3 = s3.x,
    y3 = s3.y,
    r3 = s3.distanceKm;

  const A = 2 * (x2 - x1);
  const B = 2 * (y2 - y1);
  const C = r1 * r1 - r2 * r2 - x1 * x1 + x2 * x2 - y1 * y1 + y2 * y2;

  const D = 2 * (x3 - x2);
  const E = 2 * (y3 - y2);
  const F = r2 * r2 - r3 * r3 - x2 * x2 + x3 * x3 - y2 * y2 + y3 * y3;

  const det = E * A - B * D;

  const len12 = Math.hypot(x2 - x1, y2 - y1);
  const len23 = Math.hypot(x3 - x2, y3 - y2);
  const sinAngle =
    len12 > 0 && len23 > 0 ? Math.abs(det) / (4 * len12 * len23) : 0;

  if (Math.abs(det) < MIN_DETERMINANT || sinAngle < MIN_SIN_ANGLE) {
    return {
      x: null,
      y: null,
      valid: false,
      determinant: det,
      reason:
        "Супутники розташовані майже на одній прямій (нестійкий розвʼязок)",
    };
  }

  const x = (C * E - F * B) / det;
  const y = (C * D - A * F) / -det;

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return {
      x: null,
      y: null,
      valid: false,
      determinant: det,
      reason: "Некоректний числовий результат",
    };
  }

  return { x, y, valid: true, determinant: det, reason: null };
}

export function computeLoss(x, y, satellites) {
  let sum = 0;
  for (let i = 0; i < satellites.length; i += 1) {
    const sat = satellites[i];
    const dist = Math.hypot(x - sat.x, y - sat.y);
    const error = dist - sat.distanceKm;
    sum += error * error;
  }
  return sum;
}

function computeGradient(x, y, satellites) {
  let gx = 0;
  let gy = 0;

  for (let i = 0; i < satellites.length; i += 1) {
    const sat = satellites[i];
    const dx = x - sat.x;
    const dy = y - sat.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 1e-9) continue;

    const factor = (2 * (dist - sat.distanceKm)) / dist;
    gx += factor * dx;
    gy += factor * dy;
  }

  return { gx, gy };
}

export function solveNumerical(satellites, initialGuess, options = {}) {
  const {
    maxIterations = 300,
    initialLearningRate = 0.2,
    gradTolerance = 1e-7,
    stepTolerance = 1e-8,
  } = options;

  let x = initialGuess.x;
  let y = initialGuess.y;
  let currentLoss = computeLoss(x, y, satellites);
  let lr = initialLearningRate;

  let iterations = 0;
  let converged = false;

  for (let iter = 1; iter <= maxIterations; iter += 1) {
    iterations = iter;
    const { gx, gy } = computeGradient(x, y, satellites);
    const gradNorm = Math.hypot(gx, gy);

    if (gradNorm < gradTolerance) {
      converged = true;
      break;
    }

    let accepted = false;
    let nextX = x;
    let nextY = y;
    let nextLoss = currentLoss;

    for (let attempt = 0; attempt < 25; attempt += 1) {
      nextX = x - lr * gx;
      nextY = y - lr * gy;
      nextLoss = computeLoss(nextX, nextY, satellites);

      if (nextLoss < currentLoss) {
        accepted = true;
        break;
      }
      lr *= 0.5;
    }

    if (!accepted) {
      converged = true;
      break;
    }

    const stepSize = Math.hypot(nextX - x, nextY - y);
    x = nextX;
    y = nextY;
    currentLoss = nextLoss;

    lr = Math.min(lr * 1.1, 1.0);

    if (stepSize < stepTolerance) {
      converged = true;
      break;
    }
  }

  return {
    x,
    y,
    loss: currentLoss,
    iterations,
    converged,
  };
}

export function pickInitialGuess(analytical, lastNumerical, satellites) {
  const inReasonableBounds =
    analytical.valid &&
    analytical.x >= -10 &&
    analytical.x <= 110 &&
    analytical.y >= -10 &&
    analytical.y <= 110;

  if (inReasonableBounds) {
    return { x: analytical.x, y: analytical.y, source: "analytical" };
  }

  if (lastNumerical) {
    return { x: lastNumerical.x, y: lastNumerical.y, source: "previous" };
  }

  const avgX = satellites.reduce((sum, s) => sum + s.x, 0) / satellites.length;
  const avgY = satellites.reduce((sum, s) => sum + s.y, 0) / satellites.length;
  return { x: avgX, y: avgY, source: "centroid" };
}
