import { CONFIG } from "./config.js";

export class GpsWebSocketClient {
  constructor({ onStatusChange, onSnapshot, onPacket }) {
    this.onStatusChange = onStatusChange || (() => {});
    this.onSnapshot = onSnapshot || (() => {});
    this.onPacket = onPacket || (() => {});

    this.socket = null;
    this.reconnectTimer = null;
    this.isManuallyStopped = false;

    this.satellites = new Map();

    this.maxSpreadMs = CONFIG.MAX_TIME_SPREAD_MS;

    this.stats = {
      packetsReceived: 0,
      snapshotsAccepted: 0,
      snapshotsRejectedBySpread: 0,
      lastSpreadMs: null,
    };
  }

  setMaxSpreadMs(value) {
    this.maxSpreadMs = value;
  }

  connect() {
    this.isManuallyStopped = false;
    clearTimeout(this.reconnectTimer);

    this.onStatusChange("connecting", "Підключення до емулятора...");

    try {
      this.socket = new WebSocket(CONFIG.WS_URL);
    } catch (error) {
      this.onStatusChange(
        "error",
        `Помилка створення WebSocket: ${error.message}`,
      );
      this.scheduleReconnect();
      return;
    }

    this.socket.addEventListener("open", () => {
      this.onStatusChange("connected", `Підключено до ${CONFIG.WS_URL}`);
    });

    this.socket.addEventListener("message", (event) => {
      this.handleMessage(event.data);
    });

    this.socket.addEventListener("close", () => {
      if (!this.isManuallyStopped) {
        this.onStatusChange(
          "disconnected",
          "Зʼєднання втрачено. Повторне підключення...",
        );
        this.scheduleReconnect();
      } else {
        this.onStatusChange("disconnected", "Відключено користувачем");
      }
    });

    this.socket.addEventListener("error", () => {
      this.onStatusChange("error", "Помилка WebSocket-зʼєднання");
    });
  }

  disconnect() {
    this.isManuallyStopped = true;
    clearTimeout(this.reconnectTimer);
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (!this.isManuallyStopped) {
        this.connect();
      }
    }, CONFIG.RECONNECT_DELAY_MS);
  }

  handleMessage(rawData) {
    let msg;
    try {
      msg = JSON.parse(rawData);
    } catch {
      return;
    }

    if (
      typeof msg.id !== "string" ||
      typeof msg.x !== "number" ||
      typeof msg.y !== "number" ||
      typeof msg.sentAt !== "number" ||
      typeof msg.receivedAt !== "number"
    ) {
      return;
    }

    const deltaMs = msg.receivedAt - msg.sentAt;
    if (deltaMs < 0) return;

    const distanceKm = CONFIG.SPEED_OF_LIGHT_KM_PER_MS * deltaMs;

    const prevRecord = this.satellites.get(msg.id);

    const record = {
      id: msg.id,
      x: msg.x,
      y: msg.y,
      sentAt: msg.sentAt,
      receivedAt: msg.receivedAt,
      distanceKm,
      prevX: prevRecord ? prevRecord.x : null,
      prevY: prevRecord ? prevRecord.y : null,
      prevReceivedAt: prevRecord ? prevRecord.receivedAt : null,
    };

    this.satellites.set(msg.id, record);
    this.stats.packetsReceived += 1;

    this.pruneStaleSatellites(msg.receivedAt);

    this.onPacket(record, { ...this.stats });

    this.tryEmitSnapshot();
  }

  pruneStaleSatellites(latestReceivedAt) {
    for (const [id, sat] of this.satellites.entries()) {
      if (latestReceivedAt - sat.receivedAt > CONFIG.SATELLITE_STALE_MS) {
        this.satellites.delete(id);
      }
    }
  }

  tryEmitSnapshot() {
    if (this.satellites.size < 3) return;

    const activeThree = Array.from(this.satellites.values())
      .sort((a, b) => b.receivedAt - a.receivedAt)
      .slice(0, 3);

    const newest = activeThree[0].receivedAt;
    const oldest = activeThree[2].receivedAt;
    const spreadMs = newest - oldest;

    this.stats.lastSpreadMs = spreadMs;

    if (spreadMs > this.maxSpreadMs) {
      this.stats.snapshotsRejectedBySpread += 1;
      return;
    }

    this.stats.snapshotsAccepted += 1;
    this.onSnapshot({
      satellites: activeThree,
      spreadMs,
      timestamp: newest,
      stats: { ...this.stats },
    });
  }
}
