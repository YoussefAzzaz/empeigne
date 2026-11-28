// Catalogue de démonstration : une forme (la Sillage), 12 coloris.
// cols = [tige, renforts et lacets, semelle]

export const CATS = {
  classiques: { label: 'Classiques', rayon: '01', bay: 0 },
  saison: { label: 'Saison', rayon: '02', bay: 1 },
  editions: { label: 'Éditions', rayon: '03', bay: 2 },
};

export const PRODUCTS = [
  { id: 'minuit', name: 'Minuit', cat: 'classiques', price: 129, cols: ['#1b2a4a', '#12161f', '#ece8e1'], desc: 'Tige marine, renforts nuit, semelle craie', soldOut: [36] },
  { id: 'craie', name: 'Craie', cat: 'classiques', price: 129, cols: ['#e9e5dd', '#cfc8bc', '#f6f4f0'], desc: 'Tige craie, renforts pierre, semelle blanche', soldOut: [] },
  { id: 'charbon', name: 'Charbon', cat: 'classiques', price: 129, cols: ['#2a2826', '#1a1918', '#2f2c29'], desc: 'Noir intégral, semelle charbon', soldOut: [46] },
  { id: 'dune', name: 'Dune', cat: 'classiques', price: 129, cols: ['#d8c3a5', '#b9a184', '#f0ebe2'], desc: 'Tige sable, renforts grès, semelle craie', soldOut: [] },
  { id: 'brique', name: 'Brique', cat: 'saison', price: 139, cols: ['#a5432a', '#7a2f1d', '#efe7dc'], desc: 'Tige brique, renforts rouille, semelle craie', soldOut: [37] },
  { id: 'sauge', name: 'Sauge', cat: 'saison', price: 139, cols: ['#8a9a7b', '#6b7a5d', '#ece9e0'], desc: 'Tige sauge, renforts lichen, semelle craie', soldOut: [] },
  { id: 'ocre', name: 'Ocre', cat: 'saison', price: 139, cols: ['#c58b2c', '#9a6a1e', '#f1eadc'], desc: 'Tige ocre, renforts bronze, semelle craie', soldOut: [45] },
  { id: 'petrole', name: 'Pétrole', cat: 'saison', price: 139, cols: ['#1f4e57', '#163a41', '#e8e4dc'], desc: 'Tige pétrole, renforts abysse, semelle craie', soldOut: [] },
  { id: 'signal', name: 'Signal', cat: 'editions', price: 159, cols: ['#e9e5dd', '#ff5a1f', '#f4f1ec'], desc: 'Tige craie, lacets et renforts orange signal', soldOut: [41, 44] },
  { id: 'cobalt', name: 'Cobalt', cat: 'editions', price: 159, cols: ['#2347b8', '#e9e5dd', '#f2efe9'], desc: 'Tige cobalt, lacets et renforts craie', soldOut: [38] },
  { id: 'cerise', name: 'Cerise', cat: 'editions', price: 159, cols: ['#7d1f2c', '#2a1216', '#efe6dc'], desc: 'Tige cerise, renforts cacao, semelle craie', soldOut: [] },
  { id: 'neon', name: 'Néon', cat: 'editions', price: 159, cols: ['#2a2826', '#d7ff3a', '#f2efe9'], desc: 'Tige charbon, lacets et renforts néon', soldOut: [39, 45] },
];

export const SIZES = [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46];

// Longueur de pied indicative (point de Paris : EU ≈ (cm + 1,5) × 1,5)
export const FOOT_CM = Object.fromEntries(SIZES.map((s) => [s, Math.round((s / 1.5 - 1.5) * 10) / 10]));

export const PARTS = {
  upper: {
    label: 'Tige',
    options: [
      { name: 'Craie', hex: '#e9e5dd' },
      { name: 'Sable', hex: '#d8c3a5' },
      { name: 'Sauge', hex: '#8a9a7b' },
      { name: 'Brique', hex: '#a5432a' },
      { name: 'Cerise', hex: '#7d1f2c' },
      { name: 'Cobalt', hex: '#2347b8' },
      { name: 'Marine', hex: '#1b2a4a' },
      { name: 'Charbon', hex: '#2a2826' },
    ],
  },
  accent: {
    label: 'Renforts et lacets',
    options: [
      { name: 'Signal', hex: '#ff5a1f' },
      { name: 'Néon', hex: '#d7ff3a' },
      { name: 'Ocre', hex: '#c58b2c' },
      { name: 'Craie', hex: '#e9e5dd' },
      { name: 'Pierre', hex: '#cfc8bc' },
      { name: 'Rouille', hex: '#7a2f1d' },
      { name: 'Cobalt', hex: '#2347b8' },
      { name: 'Nuit', hex: '#12161f' },
    ],
  },
  sole: {
    label: 'Semelle',
    options: [
      { name: 'Gomme', hex: '#b5835a' },
      { name: 'Blanc', hex: '#f6f4f0' },
      { name: 'Craie', hex: '#ece8e1' },
      { name: 'Sable', hex: '#d8c3a5' },
      { name: 'Signal', hex: '#ff5a1f' },
      { name: 'Charbon', hex: '#2f2c29' },
    ],
  },
};

export const CUSTOM_DEFAULT = { upper: 'Craie', accent: 'Signal', sole: 'Gomme' };
export const CUSTOM_PRICE = 169;
export const FREE_SHIPPING = 120;
export const SHIPPING = 6.9;
export const FEATURED = 'signal';

export const byId = (id) => PRODUCTS.find((p) => p.id === id);
