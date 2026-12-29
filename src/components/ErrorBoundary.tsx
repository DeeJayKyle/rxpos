// What shows when something breaks. Around the whole app (src/main.tsx), and since the 2026-12 audit around each page
// too (`page`): one damaged record used to take the menu away with the page, so nothing else could be opened.
// QuietParts: the parts that work in the background (pop-ups, watchers); one that breaks is reported and left out.
import React from 'react';
import { idbGet, idbKeys } from '../idb.ts';
import { reportError, flush } from '../crash.ts';

/** Only an administrator may save this device's records from the crash screen: the file is not encrypted (2026-12 audit) */
async function isAdministrator() {
  try {
    const kept = JSON.parse(sessionStorage.getItem('pharmapos-session') || 'null') || JSON.parse(localStorage.getItem('rxpos-remember') || 'null')?.user;
    if (!kept?.id) return false;
    const me = ((await idbGet('t:users')) || []).find((u: any) => u.id === kept.id);
    return !!me && me.role === 'admin' && !me.disabled;
  } catch { return false; }
}

export class ErrorBoundary extends React.Component<any, any> {
  override state: any = { error: null };
  static getDerivedStateFromError(error: any) { return { error }; }
  override componentDidUpdate(prev: any) { if (this.state.error && prev.page !== this.props.page) this.setState({ error: null, sent: false }); } // another page: try it
  override componentDidCatch(error: any, info: any) {
    console.error(error, info);
    reportError(error, { kind: 'crash', page: this.props.page || location.hash, componentStack: info?.componentStack });
    document.getElementById('splash')?.remove(); /* never hide the recovery screen */
    isAdministrator().then((admin) => this.setState({ admin }));
  }
  async exportData() {
    // Last-resort rescue: download whatever is stored on this device
    const data: Record<string, any> = {};
    for (const k of await idbKeys().catch(() => [])) if (String(k).startsWith('t:')) data[k.slice(2)] = await idbGet(k).catch(() => null);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = 'rxpos-rescue.json';
    a.click();
  }
  override render() {
    if (!this.state.error) return this.props.children;
    // E10: said plainly, with the three ways on: try again, the dashboard, send the report (the crash report already
    // went when it happened; Send report sends it again with the page it happened on)
    const again = () => this.setState({ error: null, sent: false });
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <h1>Something went wrong on this page</h1>
          <p>Nothing you saved is lost: your sales and stock are kept on this device. {this.props.page ? 'The other pages still work: open one from the menu, or try this one again.' : 'Try the page again, or go back to the dashboard.'}</p>
          <div className="row gap wrap">
            <button data-act="change" className="btn primary" onClick={again}>Try again</button>
            {this.props.page !== '/' && <button data-act="plain" className="btn ghost" onClick={() => { location.hash = '#/'; if (!this.props.page) again(); }}>Go to the dashboard</button>}
            <button data-act="send" className="btn ghost" disabled={this.state.sent} onClick={() => { reportError(this.state.error, { kind: 'crash', page: location.hash, sentByUser: true }); flush().catch(() => {}); this.setState({ sent: true }); }}>{this.state.sent ? 'Report sent' : 'Send report'}</button>
          </div>
          <details className="crash-more"><summary>Details for support</summary>
            <pre>{String(this.state.error?.message || this.state.error)}</pre>
            {this.state.admin && <button data-act="file" className="btn ghost sm" onClick={() => this.exportData()}>Download my data</button>}
            <button data-act="plain" className="btn ghost sm" onClick={() => location.reload()}>Reload RxPOS</button>
          </details>
        </div>
      </div>
    );
  }
}

class Quiet extends React.Component<any, any> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override componentDidCatch(error: any, info: any) { console.error(error, info); reportError(error, { kind: 'crash', page: 'background', componentStack: info?.componentStack }); }
  override render() { return this.state.broken ? null : this.props.children; }
}
export const QuietParts = ({ children }: any) => React.Children.map(children, (c) => (c ? <Quiet>{c}</Quiet> : null));
