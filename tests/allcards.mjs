// Since 29 Dec 2026 the dashboard starts with its main cards only. Suites that check the others switch every card on
// for the page's device, as a person would under Choose cards. Call it before the page first opens RxPOS.
export const allCards = (page) => page.evaluateOnNewDocument(() => {
  const d = JSON.parse(localStorage.getItem('rxpos-device') || '{}');
  if (!d.dash?.shown) localStorage.setItem('rxpos-device', JSON.stringify({ ...d, dash: { ...d.dash, shown: ['figures', 'totals', 'monthly', 'salesexp', 'chart', 'top', 'bento', 'health', 'recent', 'checks', 'stockctl', 'sellfirst', 'alertcentre', 'staffboard'] } }));
});
