// Password field with an eye button to show what you typed (hidden again when the field loses focus for a while)
import { forwardRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

// 15 Dec 2026 (from RxPos Pro): a quiet warning under the field while Caps Lock is on
export const PasswordInput = forwardRef<any, any>(function PasswordInput({ className = '', onKeyDown, onKeyUp, onBlur, ...props }, ref) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const check = (e: any) => { try { setCaps(!!e.getModifierState?.('CapsLock')); } catch { /* old browser */ } };
  return (
    <span className={'pw-wrap ' + className}>
      <input ref={ref} {...props} type={show ? 'text' : 'password'} autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onKeyDown={(e) => { check(e); onKeyDown?.(e); }} onKeyUp={(e) => { check(e); onKeyUp?.(e); }} onBlur={(e) => { setCaps(false); onBlur?.(e); }} />
      <button type="button" className="pw-eye" tabIndex={-1} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}
        onPointerDown={(e) => e.preventDefault() /* keep the cursor in the field */} onClick={() => setShow((v) => !v)}>
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
      {caps && <small className="caps-warn" role="status">Caps Lock is on</small>}
    </span>
  );
});
