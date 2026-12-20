import type { HtmlPreview, HtmlViews } from '@plug/sdk';

const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

// Runs in the opaque document. The port only carries display data, never host RPC.
const bootstrap = `
addEventListener('message', function connect(event) {
  // Detached panels render through a React portal owned by the opener.
  if (!event.ports[0] || (event.source !== parent && event.source !== parent.opener)) return;
  removeEventListener('message', connect);
  const port = event.ports[0], extensions = new Map();
  const send = value => port.postMessage({ type: 'data', value: JSON.stringify(value) });
  window.plugPreview = { send };
  addEventListener('scroll', () => port.postMessage({ type: 'scroll', value: scrollY }));
  port.onmessage = ({data}) => {
    if (data.type === 'scroll') return scrollTo(0, data.value);
    if (data.type === 'data') return dispatchEvent(new CustomEvent('plug-message', { detail: data.value }));
    if (data.type === 'detach') {
      extensions.get(data.id)?.abort();
      extensions.delete(data.id);
    }
    if (data.type === 'attach') {
      const controller = new AbortController();
      extensions.set(data.id, controller);
      const script = document.createElement('script');
      script.start = fn => fn(send, callback => addEventListener('plug-message',
        e => callback(e.detail), {signal: controller.signal}), controller.signal);
      script.textContent = 'document.currentScript.start((send,onMessage,signal)=>{\\n' + data.script + '\\n})';
      document.head.append(script);
      script.remove();
    }
  };
  dispatchEvent(new Event('plug-ready'));
});
`;

type Observer = (preview: HtmlPreview) => void;
type Frame = { owner: string; documentId: string; port: MessagePort; signal: AbortSignal; listeners: Set<(data: unknown) => void> };

export class HtmlViewsRegistry {
  private frames = new Set<Frame>();
  private observers = new Set<(frame: Frame) => void>();

  forPlugin(R: typeof import('react'), owner: string, lifetime: AbortSignal): HtmlViews {
    const observe = (handler: Observer) => {
      lifetime.throwIfAborted();
      const subscription = new AbortController();
      const active = AbortSignal.any([lifetime, subscription.signal]);
      const visit = (frame: Frame) => {
        const signal = AbortSignal.any([active, frame.signal]);
        const post = (data: unknown) => { if (!signal.aborted) frame.port.postMessage(data); };
        try {
          handler({
            owner: frame.owner, documentId: frame.documentId, signal,
            send: value => post({ type: 'data', value }),
            listen(callback) {
              signal.throwIfAborted();
              frame.listeners.add(callback);
              const remove = () => { frame.listeners.delete(callback); };
              signal.addEventListener('abort', remove, { once: true });
              return remove;
            },
            attach(script) {
              signal.throwIfAborted();
              const id = crypto.randomUUID();
              post({ type: 'attach', id, script });
              const detach = () => {
                signal.removeEventListener('abort', detach);
                if (!frame.signal.aborted) frame.port.postMessage({ type: 'detach', id });
              };
              signal.addEventListener('abort', detach, { once: true });
              return detach;
            },
          });
        } catch (error) { console.error('HTML extension failed', error); }
      };
      this.observers.add(visit);
      active.addEventListener('abort', () => this.observers.delete(visit), { once: true });
      this.frames.forEach(visit);
      return () => subscription.abort();
    };

    const Preview: HtmlViews['Preview'] = ({ html, documentId, title = 'HTML preview' }) => {
      const scroll = R.useRef({ documentId, top: 0 });
      const generation = R.useMemo(() => crypto.randomUUID(), [documentId, html]);
      const frame = R.useRef<HTMLIFrameElement>(null);
      const source = R.useMemo(() => {
        const content = html.replace(/^\s*<!doctype html>/i, '');
        return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${bootstrap}</script>${content}`;
      }, [html]);
      R.useLayoutEffect(() => {
        const element = frame.current!;
        if (scroll.current.documentId !== documentId) scroll.current = { documentId, top: 0 };
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, lifetime]);
        const channel = new MessageChannel();
        const port = channel.port1;
        const instance: Frame = { owner, documentId, port, signal, listeners: new Set() };
        port.onmessage = ({ data }) => {
          if (signal.aborted || !data) return;
          if (data.type === 'scroll' && Number.isFinite(data.value)) scroll.current.top = data.value;
          if (data.type !== 'data' || typeof data.value !== 'string' || data.value.length > 65536) return;
          let value: unknown;
          try { value = JSON.parse(data.value); } catch { return; }
          for (const listener of instance.listeners) {
            try { listener(value); } catch (error) { console.error('HTML message failed', error); }
          }
        };
        element.addEventListener('load', () => {
          element.contentWindow?.postMessage(null, '*', [channel.port2]);
          if (scroll.current.top) port.postMessage({ type: 'scroll', value: scroll.current.top });
          this.frames.add(instance);
          this.observers.forEach(visit => visit(instance));
        }, { once: true, signal });
        signal.addEventListener('abort', () => {
          this.frames.delete(instance);
          port.close();
        }, { once: true });
        return () => controller.abort();
      }, [documentId, generation]);
      return R.createElement('iframe', {
        ref: frame, key: generation, title, sandbox: 'allow-scripts', referrerPolicy: 'no-referrer',
        srcDoc: source, style: { border: 0, width: '100%', flex: '1 1 0', minHeight: 0, background: 'white' },
      });
    };
    return { Preview, observe };
  }
}
