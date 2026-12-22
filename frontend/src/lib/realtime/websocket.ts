/**
 * Zero-dependency browser client for the self-hosted realtime-server.
 *
 * Wire protocol:
 *   client -> server: subscribe { channel, auth? } | unsubscribe { channel } | ping
 *   server -> client: connection_established { data.socketId } | subscription_succeeded
 *                     | subscription_error | event { channel, event, data } | pong
 */

export type EventHandler<T = unknown> = (data: T) => void;

export type ConnectionState = "idle" | "connecting" | "connected" | "reconnecting" | "disconnected";

export interface RealtimeClientOptions {
  /** WebSocket endpoint, e.g. ws://localhost:3001/ws */
  url: string;
  appKey: string;
  /** Endpoint that signs private-* subscriptions. Default: /api/realtime/auth */
  authEndpoint?: string;
  /** Extra headers for the auth request, e.g. a bearer token. May be async. */
  authHeaders?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  /** Fetch credentials mode for the auth request. Default: "include", so session cookies are sent. */
  authCredentials?: RequestCredentials;
  /** First reconnect delay; doubles per attempt up to maxReconnectDelayMs. Default 1000. */
  initialReconnectDelayMs?: number;
  /** Default 30000. */
  maxReconnectDelayMs?: number;
  /** Interval between pings; a socket silent for two intervals is treated as dead. Default 25000. */
  pingIntervalMs?: number;
  /** Connect on construction. Default true. */
  autoConnect?: boolean;
}

/** Bind to these names to hear whether a channel's subscription went through. */
export const SUBSCRIPTION_SUCCEEDED = "realtime:subscription_succeeded";
export const SUBSCRIPTION_ERROR = "realtime:subscription_error";

type ServerMessage =
  | { type: "connection_established"; data: { socketId: string } }
  | { type: "subscription_succeeded"; channel: string }
  | { type: "subscription_error"; channel: string; error: unknown }
  | { type: "event"; channel: string; event: string; data: unknown }
  | { type: "pong" };

interface ChannelState {
  handlers: Map<string, Set<EventHandler<any>>>;
}

export class RealtimeChannel {
  constructor(
    private readonly client: RealtimeClient,
    readonly name: string,
  ) {}

  bind<T = unknown>(event: string, handler: EventHandler<T>): () => void {
    return this.client.bind(this.name, event, handler);
  }

  unbind<T = unknown>(event: string, handler?: EventHandler<T>): void {
    this.client.unbind(this.name, event, handler);
  }

  unsubscribe(): void {
    this.client.unsubscribe(this.name);
  }
}

export class RealtimeClient {
  private readonly options: Required<Omit<RealtimeClientOptions, "authHeaders">> &
    Pick<RealtimeClientOptions, "authHeaders">;

  private ws: WebSocket | null = null;
  private socketId: string | null = null;
  private state: ConnectionState = "idle";
  private readonly channels = new Map<string, ChannelState>();
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();

  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  private manuallyClosed = false;

  constructor(options: RealtimeClientOptions) {
    this.options = {
      authEndpoint: "/api/realtime/auth",
      authCredentials: "include",
      initialReconnectDelayMs: 1000,
      maxReconnectDelayMs: 30000,
      pingIntervalMs: 25000,
      autoConnect: true,
      ...options,
    };
    if (this.options.autoConnect) this.connect();
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  get currentSocketId(): string | null {
    return this.socketId;
  }

  /** Listen for connection state changes. Returns an unsubscribe function. */
  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  connect(): void {
    if (typeof WebSocket === "undefined") {
      throw new Error("RealtimeClient needs a browser WebSocket; create it on the client only.");
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.manuallyClosed = false;
    this.clearReconnectTimer();
    this.setState(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");
    this.addOnlineListener();

    const separator = this.options.url.includes("?") ? "&" : "?";
    const ws = new WebSocket(`${this.options.url}${separator}appKey=${encodeURIComponent(this.options.appKey)}`);
    this.ws = ws;

    ws.onmessage = (message) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = Date.now();
      this.handleMessage(message.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.handleClose();
    };
    // Errors are always followed by close, which drives reconnection.
    ws.onerror = () => {};
  }

  /**
   * Subscribe to a channel. Safe to call before the connection is established:
   * the subscription is sent once the server assigns a socket id, and again after every reconnect.
   */
  subscribe(channel: string): RealtimeChannel {
    if (!this.channels.has(channel)) {
      this.channels.set(channel, { handlers: new Map() });
      if (this.socketId) void this.sendSubscribe(channel, this.socketId);
    }
    return new RealtimeChannel(this, channel);
  }

  /** Listen for an event on a channel. Returns a function that removes the handler. */
  bind<T = unknown>(channel: string, event: string, handler: EventHandler<T>): () => void {
    const state = this.channels.get(channel);
    if (!state) throw new Error(`Subscribe to "${channel}" before binding to it.`);

    let handlers = state.handlers.get(event);
    if (!handlers) {
      handlers = new Set();
      state.handlers.set(event, handlers);
    }
    handlers.add(handler);
    return () => this.unbind(channel, event, handler);
  }

  /** Remove one handler, or every handler for the event when none is given. */
  unbind<T = unknown>(channel: string, event: string, handler?: EventHandler<T>): void {
    const handlers = this.channels.get(channel)?.handlers;
    if (!handlers) return;
    if (handler) handlers.get(event)?.delete(handler);
    else handlers.delete(event);
  }

  unsubscribe(channel: string): void {
    if (!this.channels.delete(channel)) return;
    if (this.socketId) this.send({ type: "unsubscribe", channel });
  }

  /** Close the connection and stop reconnecting. Subscriptions are kept for a later connect(). */
  disconnect(): void {
    this.manuallyClosed = true;
    this.clearReconnectTimer();
    this.stopPing();
    this.removeOnlineListener();
    this.socketId = null;
    this.reconnectAttempt = 0;

    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close(1000, "client disconnect");
    this.setState("disconnected");
  }

  private handleMessage(raw: unknown): void {
    let message: ServerMessage;
    try {
      message = JSON.parse(String(raw)) as ServerMessage;
    } catch {
      return;
    }

    switch (message.type) {
      case "connection_established": {
        const socketId = message.data.socketId;
        this.socketId = socketId;
        this.reconnectAttempt = 0;
        this.setState("connected");
        this.startPing();
        for (const channel of this.channels.keys()) void this.sendSubscribe(channel, socketId);
        break;
      }
      case "subscription_succeeded":
        this.emit(message.channel, SUBSCRIPTION_SUCCEEDED, { channel: message.channel });
        break;
      case "subscription_error":
        this.emit(message.channel, SUBSCRIPTION_ERROR, { channel: message.channel, error: message.error });
        break;
      case "event":
        this.emit(message.channel, message.event, message.data);
        break;
      case "pong":
        break;
    }
  }

  private async sendSubscribe(channel: string, socketId: string): Promise<void> {
    if (!channel.startsWith("private-")) {
      this.send({ type: "subscribe", channel });
      return;
    }

    try {
      const auth = await this.authorize(socketId, channel);
      // The socket may have reconnected, or the channel been dropped, while auth was in flight.
      if (this.socketId !== socketId || !this.channels.has(channel)) return;
      this.send({ type: "subscribe", channel, auth });
    } catch (error) {
      if (this.socketId === socketId) this.emit(channel, SUBSCRIPTION_ERROR, { channel, error });
    }
  }

  private async authorize(socketId: string, channel: string): Promise<string> {
    const { authHeaders } = this.options;
    const extraHeaders = typeof authHeaders === "function" ? await authHeaders() : authHeaders;

    const response = await fetch(this.options.authEndpoint, {
      method: "POST",
      credentials: this.options.authCredentials,
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body: JSON.stringify({ socketId, channel }),
    });
    if (!response.ok) throw new Error(`Channel auth for "${channel}" failed with ${response.status}`);

    const body = (await response.json()) as { auth?: unknown };
    if (typeof body.auth !== "string") throw new Error(`Channel auth for "${channel}" returned no auth`);
    return body.auth;
  }

  private handleClose(): void {
    this.ws = null;
    this.socketId = null;
    this.stopPing();
    if (this.manuallyClosed) return;
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.setState("reconnecting");

    // Exponential backoff with "equal jitter": half fixed, half random, so clients spread out.
    const { initialReconnectDelayMs, maxReconnectDelayMs } = this.options;
    const ceiling = Math.min(maxReconnectDelayMs, initialReconnectDelayMs * 2 ** this.reconnectAttempt);
    const delay = ceiling / 2 + Math.random() * (ceiling / 2);
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.lastMessageAt = Date.now();
    const interval = this.options.pingIntervalMs;
    this.pingTimer = setInterval(() => {
      if (Date.now() - this.lastMessageAt > interval * 2) {
        // No pong or other traffic: the connection is half-open. Closing triggers a reconnect.
        this.ws?.close(4000, "heartbeat timeout");
        return;
      }
      this.send({ type: "ping" });
    }, interval);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  // Reconnect right away when the network comes back instead of waiting out the backoff.
  private readonly handleOnline = () => {
    if (this.reconnectTimer) {
      this.clearReconnectTimer();
      this.connect();
    }
  };

  private addOnlineListener(): void {
    if (typeof window !== "undefined") window.addEventListener("online", this.handleOnline);
  }

  private removeOnlineListener(): void {
    if (typeof window !== "undefined") window.removeEventListener("online", this.handleOnline);
  }

  private send(message: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  private emit(channel: string, event: string, data: unknown): void {
    const handlers = this.channels.get(channel)?.handlers.get(event);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      try {
        handler(data);
      } catch (error) {
        console.error(`Realtime handler for "${event}" on "${channel}" threw`, error);
      }
    }
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }
}
