/**
 * True in the copy served as plain files on a public page (docs/en-ligne.md). Everything stays in the visitor's browser
 * there: whatever would send a plan elsewhere is switched off, and the page forbids the browser to call another site.
 */
export const online = import.meta.env.VITE_ONLINE_COPY === 'true';
