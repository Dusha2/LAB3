export class MetricsTracker {
  constructor() {
    this.reset();
  }

  reset() {
    this.startedAt = null;
    this.totalFrames = 0;

    this.analytical = this._createMethodBucket();
    this.numerical = this._createMethodBucket();

    this.analyticalUnstable = 0;
    this.analyticalOutOfBounds = 0;

    this.diffSum = 0;
    this.diffMax = 0;
    this.diffCount = 0;
  }

  _createMethodBucket() {
    return {
      validCount: 0,
      stepSum: 0,
      stepMax: 0,
      stepCount: 0,
      jitterSqSum: 0,
      jitterCount: 0,
      lossSum: 0,
      lossCount: 0,
      recent: [],
      lastFrameIndex: -2,
    };
  }

  record({ analytical, analyticalLoss, numerical, timestamp }) {
    if (this.startedAt === null) {
      this.startedAt = timestamp;
    }

    const numRmsM = Math.sqrt(numerical.loss / 3) * 1000;
    if (numRmsM > 1000) {
      this.analytical.recent = [];
      this.numerical.recent = [];
      return;
    }

    const numRecent = this.numerical.recent;
    if (numRecent.length > 0) {
      const prevNum = numRecent[numRecent.length - 1];
      const teleportM =
        Math.hypot(numerical.x - prevNum.x, numerical.y - prevNum.y) * 1000;
      if (teleportM > 3000) {
        this.analytical.recent = [];
        this.numerical.recent = [];
      }
    }

    const frameIdx = this.totalFrames;
    this.totalFrames += 1;

    this._recordPoint(
      this.numerical,
      numerical.x,
      numerical.y,
      numerical.loss,
      frameIdx,
    );

    if (analytical.valid) {
      const outOfBounds =
        analytical.x < 0 ||
        analytical.x > 100 ||
        analytical.y < 0 ||
        analytical.y > 100;
      if (outOfBounds) {
        this.analyticalOutOfBounds += 1;
      }

      this._recordPoint(
        this.analytical,
        analytical.x,
        analytical.y,
        analyticalLoss,
        frameIdx,
      );

      const diffM =
        Math.hypot(analytical.x - numerical.x, analytical.y - numerical.y) *
        1000;
      this.diffSum += diffM;
      this.diffCount += 1;
      if (diffM > this.diffMax) this.diffMax = diffM;
    } else {
      this.analyticalUnstable += 1;
      this.analytical.recent = [];
    }
  }

  _recordPoint(bucket, x, y, loss, frameIdx) {
    bucket.validCount += 1;
    if (Number.isFinite(loss)) {
      bucket.lossSum += loss;
      bucket.lossCount += 1;
    }

    if (frameIdx !== bucket.lastFrameIndex + 1) {
      bucket.recent = [];
    }
    bucket.lastFrameIndex = frameIdx;

    const pt = { x, y };
    const n = bucket.recent.length;

    if (n >= 1) {
      const prev = bucket.recent[n - 1];
      const stepM = Math.hypot(pt.x - prev.x, pt.y - prev.y) * 1000;
      bucket.stepSum += stepM;
      bucket.stepCount += 1;
      if (stepM > bucket.stepMax) bucket.stepMax = stepM;
    }

    bucket.recent.push(pt);
    if (bucket.recent.length > 3) {
      bucket.recent.shift();
    }

    if (bucket.recent.length === 3) {
      const [p0, p1, p2] = bucket.recent;
      const midX = (p0.x + p2.x) / 2;
      const midY = (p0.y + p2.y) / 2;
      const devM = Math.hypot(p1.x - midX, p1.y - midY) * 1000;
      const normDev = devM / Math.sqrt(1.5);
      bucket.jitterSqSum += normDev * normDev;
      bucket.jitterCount += 1;
    }
  }

  _summarizeBucket(bucket) {
    const avgStepM =
      bucket.stepCount > 0 ? bucket.stepSum / bucket.stepCount : null;
    const jitterM =
      bucket.jitterCount > 0
        ? Math.sqrt(bucket.jitterSqSum / bucket.jitterCount)
        : null;
    const avgLoss =
      bucket.lossCount > 0 ? bucket.lossSum / bucket.lossCount : null;
    const rmsResidualM =
      avgLoss !== null ? Math.sqrt(avgLoss / 3) * 1000 : null;

    return {
      validCount: bucket.validCount,
      avgStepM,
      maxStepM: bucket.stepCount > 0 ? bucket.stepMax : null,
      jitterM,
      avgLoss,
      rmsResidualM,
    };
  }

  getSummary(currentTimestamp) {
    const elapsedSec =
      this.startedAt !== null && currentTimestamp
        ? Math.max(0, (currentTimestamp - this.startedAt) / 1000)
        : 0;

    return {
      elapsedSec,
      totalFrames: this.totalFrames,
      analyticalUnstable: this.analyticalUnstable,
      analyticalOutOfBounds: this.analyticalOutOfBounds,
      avgDiffM: this.diffCount > 0 ? this.diffSum / this.diffCount : null,
      maxDiffM: this.diffCount > 0 ? this.diffMax : null,
      analytical: this._summarizeBucket(this.analytical),
      numerical: this._summarizeBucket(this.numerical),
    };
  }
}
