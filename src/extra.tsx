// A part of a page whose code loads only when it is shown, and may be missing (24 Dec 2026): on the web version the
// internet can drop before it was ever loaded. React.lazy would then replace the whole page with an error, a sale
// included. This shows nothing instead, says so once for a part someone opened (it has onClose), and tries again the
// next time it is shown.
import { useEffect, useState } from 'react';
import { toast } from './feedback.tsx';

export function extra(loader: () => Promise<{ default: any }>) {
  let Part: any = null;
  return function Extra(props: any) {
    const [, loaded] = useState(0);
    useEffect(() => {
      if (Part) return undefined;
      let here = true;
      loader().then((m) => { Part = m.default; if (here) loaded(1); }).catch(() => {
        if (here && props.onClose) { toast('This part could not be loaded. Check the internet connection and try again.', 'error'); props.onClose(); }
      });
      return () => { here = false; };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once each time it is shown
    return Part ? <Part {...props} /> : null;
  };
}
