import { derived } from 'svelte/store';
import { locale } from '$lib/i18n';

const en = {
  view: 'State of the house', before: 'Before', works: 'Works', after: 'After',
  beforeHelp: 'The house as it is today', worksHelp: 'Everything at once, with what goes and what comes in colour',
  afterHelp: 'The finished project. What you draw here is to be built; an existing wall you delete is to be demolished',
  status: 'Works', existing: 'Existing', demolish: 'Demolish', new: 'Build', followsWall: 'Follows its wall.',
  quantities: 'Quantities', close: 'Close', copy: 'Copy as table', copied: 'Copied', copyFailed: 'Copying failed',
  noWorks: 'Nothing is marked yet. Select a wall, door or window and choose Demolish or Build.',
  allFloors: 'Whole house', item: 'Item', quantity: 'Quantity',
  wallsDown: 'Walls to demolish', rubble: 'Wall volume to remove', wallsUp: 'Walls to build', faces: 'New faces to finish (both sides)',
  closed: 'Openings to wall up', cut: 'Openings to cut', newDoors: 'Doors in new walls', newWindows: 'Windows in new walls',
  floorBefore: 'Floor area before', floorAfter: 'Floor area after', unknown: 'unknown',
  note: 'Wall areas are one side, openings taken off. This plan does not say which walls carry load: have that checked before any demolition.',
  pdfPage: 'PDF page', pdfOpen: 'Place on the plan', pdfCancel: 'Cancel', pdfReading: 'Reading the PDF…',
  pdfFailed: 'This PDF could not be read. Check that it is not damaged or protected by a password.',
  pdfScale: 'Placed as if printed at 1:100. Check it with “Fit to plan” in the background image properties, on a dimension you know.',
  importPlan: 'Import a plan', importPlanHelp: 'PDF or image, behind the drawing',
};
const fr: typeof en = {
  view: 'État de la maison', before: 'Avant', works: 'Travaux', after: 'Après',
  beforeHelp: 'La maison telle qu’elle est aujourd’hui', worksHelp: 'Tout à la fois : ce qui disparaît et ce qui arrive en couleur',
  afterHelp: 'Le projet fini. Ce que vous dessinez ici est à créer ; un mur existant que vous supprimez passe à démolir',
  status: 'Travaux', existing: 'Existant', demolish: 'À démolir', new: 'À créer', followsWall: 'Suit son mur.',
  quantities: 'Quantités', close: 'Fermer', copy: 'Copier en tableau', copied: 'Copié', copyFailed: 'La copie a échoué',
  noWorks: 'Rien n’est encore marqué. Sélectionnez un mur, une porte ou une fenêtre, puis « À démolir » ou « À créer ».',
  allFloors: 'Toute la maison', item: 'Poste', quantity: 'Quantité',
  wallsDown: 'Murs à démolir', rubble: 'Volume de mur à évacuer', wallsUp: 'Murs à créer', faces: 'Faces neuves à finir (deux côtés)',
  closed: 'Ouvertures à reboucher', cut: 'Ouvertures à percer', newDoors: 'Portes dans les murs créés', newWindows: 'Fenêtres dans les murs créés',
  floorBefore: 'Surface au sol avant', floorAfter: 'Surface au sol après', unknown: 'inconnue',
  note: 'Surfaces de mur sur une face, ouvertures déduites. Ce plan ne dit pas quels murs sont porteurs : faites-le vérifier avant toute démolition.',
  pdfPage: 'Page du PDF', pdfOpen: 'Placer sur le plan', pdfCancel: 'Annuler', pdfReading: 'Lecture du PDF…',
  pdfFailed: 'Ce PDF n’a pas pu être lu. Vérifiez qu’il n’est ni abîmé ni protégé par un mot de passe.',
  pdfScale: 'Placé comme s’il était imprimé au 1/100. Vérifiez avec « Ajuster au plan » dans les propriétés de l’image de fond, sur une cote connue.',
  importPlan: 'Importer un plan', importPlanHelp: 'PDF ou image, derrière le dessin',
};
export type WorkText = keyof typeof en;

/** The module's own text: French or, in every other language, English. */
export const w = derived(locale, language => (key: WorkText) => (language === 'fr' ? fr : en)[key]);
