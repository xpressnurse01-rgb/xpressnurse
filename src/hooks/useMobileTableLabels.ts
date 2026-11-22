import { useEffect, useRef } from 'react';

// Retain the desktop table and its headers while giving each mobile field a label.
export function useMobileTableLabels() {
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    let frame = 0;
    const update = () => {
      region.querySelectorAll<HTMLTableElement>('table.data-table').forEach(table => {
        const headers = Array.from(table.tHead?.rows[0]?.cells || []).map(cell => cell.textContent?.trim() || 'Select record');
        if (!headers.length) return;
        table.dataset.mobileReady = 'true';
        Array.from(table.tBodies).forEach(body => Array.from(body.rows).forEach(row => {
          let column = 0;
          Array.from(row.cells).forEach(cell => {
            cell.dataset.label = cell.colSpan > 1 ? '' : headers[column] || 'Details';
            column += cell.colSpan;
          });
        }));
      });
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    });
    update();
    observer.observe(region, { childList: true, subtree: true, characterData: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return regionRef;
}
