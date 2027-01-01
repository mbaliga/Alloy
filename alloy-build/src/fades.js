// A row that runs on past its end fades out there, so it can be seen to scroll.
export function fades(e) { const look = () => { e.classList.toggle('on-right', e.scrollWidth - e.clientWidth - e.scrollLeft > 4); e.classList.toggle('on-left', e.scrollLeft > 4); }; if (!e._fades) { e._fades = true; e.addEventListener('scroll', look, { passive: true }); } look(); }
