// The ten seconds before an idle sign-out (src/idlesignout.ts): a bar at the top with the seconds left. Any touch, click
// or key keeps the person signed in (the sign-out watches those itself; this only shows what is coming).
import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';

export default function IdleCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    let tick: any;
    const on = (e: any) => {
      clearInterval(tick);
      const s = Number(e.detail?.seconds) || 0;
      setLeft(s);
      if (s > 0) tick = setInterval(() => setLeft((x) => (x > 1 ? x - 1 : 0)), 1000);
    };
    window.addEventListener('rxpos:idle-countdown', on);
    return () => { window.removeEventListener('rxpos:idle-countdown', on); clearInterval(tick); };
  }, []);
  if (!left) return null;
  return (
    <div className="idle-countdown" role="alert">
      <LogOut size={16} aria-hidden="true" /><span>Signing out in <strong>{left}</strong> s: nobody has used the till for a while. Touch anything to stay signed in.</span>
    </div>
  );
}
