// サーバーとの通信

// GitHub Pages から開いたときに接続するサーバー(Renderに置いたら、そのURLに合わせる)
export const RENDER_URL = 'wss://dice-roll-battle.onrender.com/ws';

export function serverUrl() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  if (location.hostname.endsWith('github.io')) return RENDER_URL;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = {};
    this.onclose = null;
  }

  on(type, fn) { this.handlers[type] = fn; }

  connect() {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === 1) return resolve();
      const ws = new WebSocket(serverUrl());
      this.ws = ws;
      const timer = setTimeout(() => { reject(new Error('timeout')); try { ws.close(); } catch { /* */ } }, 90000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('error')); };
      ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.onclose?.(); } };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this.handlers[msg.t]?.(msg);
      };
    });
  }

  send(msg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); }

  close() { const ws = this.ws; this.ws = null; ws?.close(); }

  get connected() { return !!this.ws && this.ws.readyState === 1; }
}
