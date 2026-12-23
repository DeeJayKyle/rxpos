// A long table draws only the rows near the screen (src/virtualrows.tsx). This scrolls through all of it, a screen at a
// time, and returns how many different rows were seen and the most drawn at once.
export const allRows = (page, table) => page.evaluate(async (sel) => {
  const tick = () => new Promise((r) => setTimeout(r, 60));
  const seen = new Set(); let most = 0;
  const body = document.querySelector(sel + ' tbody');
  body.firstElementChild.scrollIntoView({ block: 'start', behavior: 'instant' }); await tick();
  for (let i = 0; i < 400; i++) {
    const rows = [...body.querySelectorAll(':scope > tr:not(.vspace)')];
    most = Math.max(most, rows.length);
    for (const r of rows) seen.add(r.dataset.vrow ?? r.innerText);
    const last = rows[rows.length - 1];
    if (last === [...body.children].filter((x) => x.offsetHeight > 0).pop() && last.getBoundingClientRect().bottom <= innerHeight + 2) break;
    const mid = rows.filter((r) => r.getBoundingClientRect().top < innerHeight).pop() || last;
    mid.scrollIntoView({ block: 'start', behavior: 'instant' }); await tick();
    if (last.isConnected && mid === last) { last.scrollIntoView({ block: 'end', behavior: 'instant' }); await tick(); break; }
  }
  body.firstElementChild.scrollIntoView({ block: 'start', behavior: 'instant' }); await tick(); await tick(); // back to the top
  return { seen: seen.size, most };
}, table);
