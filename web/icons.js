// A single 24 px stroke grid, inlined at build time.
const paths = {
  shield: 'M12 2 3.8 5.5v5.2c0 5.7 3.5 9.1 8.2 11.3 4.7-2.2 8.2-5.6 8.2-11.3V5.5L12 2Z M8.5 12 11 14.5l4.8-5',
  question: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4.5 2.6c-1 .5-1.5 1-1.5 2.1 M12 17h.01',
  folder: 'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z M2 10h20',
  folderOpen: 'M2 17V6a2 2 0 0 1 2-2h5l3 3h7a2 2 0 0 1 2 2 M2 18l3-7h18l-3 8a2 2 0 0 1-2 1H4a2 2 0 0 1-2-2Z',
  chevron: 'm6 9 6 6 6-6', left: 'm15 6-6 6 6 6', right:'m9 6 6 6-6 6',
  compare: 'M9 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5 M15 5h5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5 M12 2v20',
  download:'M12 3v12m-5-5 5 5 5-5 M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m-7 3h2',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 5 5 6',
  filter:'M3 5h18M6 12h12M9 19h6',
  history:'M3 10a9 9 0 1 1 1.6 7M3 5v5h5M12 7v5l3 2',
  wrap:'M3 6h18M3 12h14a3 3 0 0 1 0 6h-5m3-3-3 3 3 3M3 18h4',
  copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2',
  close:'M6 6l12 12M6 18 18 6', alert:'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3l8-14ZM12 9v4m0 4h.01',
  pin:'m15 3 6 6m-7-5L8 10l-4 1 9 9 1-4 6-6M9 15l-6 6',
  check:'M4 12l5 5L20 6', lock:'M5 10h14v11H5V10Zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3',
  file:'M6 3h8l5 5v13H5V3h1Zm8 0v6h5M9 13h6m-6 4h6'
}
export const symbols = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true" class="sprites">' +
  Object.entries(paths).map(([key,d]) => '<symbol id="ico-' + key + '" viewBox="0 0 24 24"><path d="' + d + '"/></symbol>').join('') + '</svg>'
export function icon(name) {
  return '<svg class="icon" aria-hidden="true"><use href="#ico-' + name + '"/></svg>'
}
