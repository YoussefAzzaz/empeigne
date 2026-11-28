// Empeigne — orchestration GSAP de la boutique
import {
  PRODUCTS, CATS, SIZES, FOOT_CM, PARTS, CUSTOM_DEFAULT, CUSTOM_PRICE,
  FREE_SHIPPING, SHIPPING, FEATURED, byId,
} from './data.js';

const { gsap, ScrollTrigger, ScrollToPlugin, Flip, SplitText, CustomEase, Draggable, InertiaPlugin, MotionPathPlugin } = window;
gsap.registerPlugin(ScrollTrigger, ScrollToPlugin, Flip, SplitText, CustomEase, Draggable, InertiaPlugin, MotionPathPlugin);
// courbes du système (taste-skill) : entrée, trajet, interface — sans rebond
CustomEase.create('enter', 'M0,0 C0.22,1 0.36,1 1,1');
CustomEase.create('io', 'M0,0 C0.65,0 0.35,1 1,1');
CustomEase.create('ui', 'M0,0 C0.2,0.8 0.2,1 1,1');

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const root = document.documentElement;
const reduced = root.classList.contains('reduced');
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const euro = (n) => money.format(n).replace(/,00(?=\s?€)/, '');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const yieldTask = () => new Promise((r) => setTimeout(r, 0));
const navH = () => $('#nav').offsetHeight;

let S3 = null;            // boutique 3D (si disponible)
let walkTl = null, walkST = null;
const thumbs = {};        // vignettes rendues depuis la 3D
const customThumbs = {};

/* ==================================================================
   Rendu des listes
================================================================== */
function renderGrid() {
  $('#grid').innerHTML = PRODUCTS.map((p) => `
    <li class="niche" data-id="${p.id}" data-cat="${p.cat}">
      <button class="niche__btn" type="button" data-open-cabine="${p.id}" aria-label="Essayer la Sillage ${p.name} en cabine, ${euro(p.price)}">
        <span class="niche__box">
          <span class="niche__glow"></span>
          <span class="niche__led"></span>
          <span class="niche__swatch" style="--u:${p.cols[0]};--a:${p.cols[1]};--s:${p.cols[2]}"></span>
          <img class="niche__img" alt="" width="720" height="540" decoding="async" hidden>
          <span class="niche__shelf"></span>
        </span>
        <span class="niche__meta">
          <span class="niche__row"><span class="niche__name">${p.name}</span><span class="tag">${euro(p.price)}</span></span>
          <span class="niche__desc">${p.desc}</span>
          <span class="dots" aria-hidden="true">${p.cols.map((c) => `<i style="--c:${c}"></i>`).join('')}</span>
        </span>
      </button>
    </li>`).join('');
}

function renderControls() {
  $('#cab-ways').innerHTML = PRODUCTS.map((p) => `
    <label class="swatch" title="${p.name}">
      <input type="radio" name="cab-way" value="${p.id}" aria-label="${p.name}, ${euro(p.price)}">
      <span style="--u:${p.cols[0]};--a:${p.cols[1]};--s:${p.cols[2]}"></span>
    </label>`).join('');
  $('#cab-sizes').innerHTML = SIZES.map((s) => `
    <label class="size"><input type="radio" name="cab-size" value="${s}" aria-describedby="cab-error"><span>${s}</span></label>`).join('');

  $('#parts').innerHTML = Object.entries(PARTS).map(([key, part]) => `
    <fieldset class="part" data-part="${key}">
      <legend>${part.label} <span class="legend-val" data-part-val="${key}">${CUSTOM_DEFAULT[key]}</span></legend>
      <div class="swatches">
        ${part.options.map((o) => `
          <label class="swatch" title="${o.name}">
            <input type="radio" name="part-${key}" value="${o.name}" ${o.name === CUSTOM_DEFAULT[key] ? 'checked' : ''} aria-label="${part.label} : ${o.name}">
            <span style="--c:${o.hex}"></span>
          </label>`).join('')}
      </div>
    </fieldset>`).join('');
  $('#atelier-size').insertAdjacentHTML('beforeend', SIZES.map((s) => `<option value="${s}">${s}</option>`).join(''));

  const rows = $$('#size-table tr');
  rows[0].insertAdjacentHTML('beforeend', SIZES.map((s) => `<td>${s}</td>`).join(''));
  rows[1].insertAdjacentHTML('beforeend', SIZES.map((s) => `<td>${String(FOOT_CM[s]).replace('.', ',')}</td>`).join(''));
}

function applyThumbs() {
  $$('.niche').forEach((li) => {
    const src = thumbs[li.dataset.id];
    if (!src) return;
    const img = $('.niche__img', li);
    img.src = src;
    img.hidden = false;
    $('.niche__swatch', li).hidden = true;
  });
}

/* ==================================================================
   Panier
================================================================== */
const CART_KEY = 'empeigne-cart-v1';
let cart = (() => { try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { return []; } })();
const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* stockage indisponible */ } };

function totals() {
  const sub = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const ship = sub === 0 || sub >= FREE_SHIPPING ? 0 : SHIPPING;
  return { sub, ship, total: sub + ship, count: cart.reduce((s, i) => s + i.qty, 0) };
}

function updateCount(bump) {
  const { count } = totals();
  $$('[data-cart-count]').forEach((b) => {
    b.textContent = count;
    if (bump && !reduced) gsap.fromTo(b, { scale: 1.4 }, { scale: 1, duration: 0.5, ease: 'enter' });
  });
}

function thumbFor(item) {
  if (!item.custom) return thumbs[item.id] || '';
  if (!customThumbs[item.key] && S3) customThumbs[item.key] = S3.renderThumb(item.cols, { w: 360, h: 270 });
  return customThumbs[item.key] || '';
}

function renderCart() {
  const t = totals();
  $('#cart-list').innerHTML = cart.map((i) => {
    const src = thumbFor(i);
    const img = src
      ? `<img class="cart-item__img" src="${src}" alt="">`
      : `<span class="cart-item__img" style="background:linear-gradient(135deg, ${i.cols[0]} 0 55%, ${i.cols[1]} 55% 75%, ${i.cols[2]} 75%)"></span>`;
    return `
    <li class="cart-item" data-key="${i.key}">
      ${img}
      <div>
        <p class="cart-item__name">Sillage ${i.name}</p>
        <p class="cart-item__meta">Pointure ${i.size}${i.custom ? ` · ${i.desc}` : ''}</p>
        <div class="qty" role="group" aria-label="Quantité">
          <button type="button" data-qty="-1" aria-label="Retirer une paire">−</button>
          <output aria-live="polite">${i.qty}</output>
          <button type="button" data-qty="1" aria-label="Ajouter une paire">+</button>
        </div>
      </div>
      <div class="cart-item__price">${euro(i.price * i.qty)}<button class="cart-item__remove" type="button" data-remove>Retirer</button></div>
    </li>`;
  }).join('');
  const empty = cart.length === 0;
  $('#cart-empty').hidden = !empty;
  $('#cart-foot').hidden = empty;
  $('#cart-list').hidden = empty;
  $('#cart-sub').textContent = euro(t.sub);
  $('#cart-ship').textContent = t.ship ? euro(t.ship) : 'Offerte';
  $('#cart-total').textContent = euro(t.total);
  $('#cart-note').textContent = !t.sub ? '' : t.sub < FREE_SHIPPING
    ? `Plus que ${euro(FREE_SHIPPING - t.sub)} pour la livraison offerte.`
    : 'Livraison offerte, retour gratuit sous 30 jours.';
}

function addToCart(item) {
  const found = cart.find((i) => i.key === item.key);
  if (found) found.qty += 1; else cart.push({ ...item, qty: 1 });
  saveCart(); renderCart(); updateCount(true);
}

function removeItem(key, li) {
  const done = () => { cart = cart.filter((i) => i.key !== key); saveCart(); renderCart(); updateCount(); };
  if (reduced || !li) { done(); return; }
  gsap.to(li, {
    opacity: 0, x: 28, duration: 0.25, ease: 'ui',
    onComplete: () => {
      const state = Flip.getState($$('.cart-item'));
      li.remove();
      Flip.from(state, { duration: 0.4, ease: 'ui', onComplete: done });
    },
  });
}

/* ==================================================================
   Verrou de défilement + dialogues
================================================================== */
function lock(on) {
  if (on) {
    const sw = window.innerWidth - root.clientWidth;
    root.classList.add('is-locked');
    document.body.style.paddingRight = sw ? `${sw}px` : '';
    $('#nav').style.paddingRight = sw ? `${sw}px` : '';
  } else if ($('#cabine').hidden && $('#cart').hidden && $('#menu').hidden) {
    root.classList.remove('is-locked');
    document.body.style.paddingRight = '';
    $('#nav').style.paddingRight = '';
  }
}

let cartReturn = null;
function openCart() {
  const el = $('#cart');
  if (!el.hidden) return;
  cartReturn = document.activeElement;
  showCaisse(false);
  renderCart();
  el.hidden = false;
  lock(true);
  const d = reduced ? 0 : 1;
  gsap.fromTo('.cart__backdrop', { opacity: 0 }, { opacity: 1, duration: 0.3 * d, ease: 'ui' });
  gsap.fromTo('.cart__panel', { xPercent: 100 }, { xPercent: 0, duration: 0.6 * d, ease: 'enter' });
  if (d) gsap.from('.cart-item, .cart__empty > *', { x: 28, opacity: 0, duration: 0.5, stagger: 0.05, ease: 'enter', delay: 0.15 });
  $('#cart .cart__top .iconbtn').focus({ preventScroll: true });
}

function closeCart() {
  const el = $('#cart');
  if (el.hidden) return;
  const d = reduced ? 0 : 1;
  gsap.to('.cart__backdrop', { opacity: 0, duration: 0.25 * d });
  gsap.to('.cart__panel', {
    xPercent: 100, duration: 0.42 * d, ease: 'io',
    onComplete: () => { el.hidden = true; lock(false); cartReturn?.focus?.({ preventScroll: true }); },
  });
}

/* ---------- caisse : ticket imprimé ---------- */
function showCaisse(on) {
  $('#cart-view').hidden = on;
  $('#caisse').hidden = !on;
}

function barcode() {
  let out = '';
  for (let i = 0; i < 46; i++) out += `<i style="--w:${[1, 1, 2, 3][(i * 7 + (i % 5)) % 4]}px"></i>`;
  return out;
}

function checkout() {
  if (!cart.length) return;
  const t = totals();
  const now = new Date();
  const no = `EMP-${String(Math.floor(1000 + Math.random() * 9000))}`;
  const date = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  const lines = [
    '<div class="receipt__head"><b>Empeigne</b>Boutique en ligne</div>',
    `<div class="receipt__line"><span>${date}</span><span data-no>${no}</span></div>`,
    '<div class="receipt__sep"></div>',
    ...cart.map((i) => `<div class="receipt__line"><span>${i.qty} × Sillage ${i.name}, ${i.size}</span><span>${euro(i.price * i.qty)}</span></div>`),
    '<div class="receipt__sep"></div>',
    `<div class="receipt__line"><span>Sous-total</span><span>${euro(t.sub)}</span></div>`,
    `<div class="receipt__line"><span>Livraison</span><span>${t.ship ? euro(t.ship) : 'Offerte'}</span></div>`,
    `<div class="receipt__line receipt__total"><span>Total TTC</span><span>${euro(t.total)}</span></div>`,
    `<div class="receipt__barcode" aria-hidden="true">${barcode()}</div>`,
    '<div class="receipt__foot">Merci de votre visite</div>',
  ];
  $('#receipt-paper').innerHTML = lines.join('');
  $('#pay').textContent = `Payer ${euro(t.total)}`;
  $('#caisse-actions').hidden = false;
  $('#caisse-done').hidden = true;
  gsap.set('#stamp', { opacity: 0 });
  showCaisse(true);
  $('#pay').focus({ preventScroll: true });
  if (reduced) return;
  gsap.timeline()
    .fromTo('#receipt', { clipPath: 'inset(0% 0% 100% 0%)', y: -16 }, { clipPath: 'inset(0% 0% 0% 0%)', y: 0, duration: 1.7, ease: 'steps(18)', clearProps: 'clipPath' })
    .from('.receipt__barcode i', { scaleY: 0, duration: 0.3, stagger: 0.008, ease: 'ui' }, '-=0.45')
    .from('#caisse-actions', { y: 12, autoAlpha: 0, duration: 0.45, ease: 'enter' }, '-=0.25');
}

function pay() {
  const no = $('#receipt-paper [data-no]')?.textContent || '';
  $('#caisse-actions').hidden = true;
  cart = []; saveCart(); renderCart(); updateCount();
  const done = $('#caisse-done');
  done.innerHTML = `<b>Commande ${no} enregistrée.</b> Paiement de démonstration : aucune carte n'a été débitée.`;
  done.hidden = false;
  if (reduced) { gsap.set('#stamp', { opacity: 0.9 }); return; }
  gsap.timeline()
    .fromTo('#stamp', { opacity: 0, scale: 1.9, rotation: -26 }, { opacity: 0.9, scale: 1, rotation: -11, duration: 0.38, ease: 'enter' })
    .from(done, { y: 10, autoAlpha: 0, duration: 0.45, ease: 'enter' }, 0.25);
}

/* ---------- boîte à chaussures qui vole vers le panier ---------- */
function flyToCart(fromEl, cols) {
  if (reduced || !fromEl) return;
  const target = $$('[data-open-cart]').filter((b) => b.offsetParent !== null && b.getBoundingClientRect().width > 0)
    .sort((a, b) => (b.closest('#cabine') ? 1 : 0) - (a.closest('#cabine') ? 1 : 0))[0];
  if (!target) return;
  const a = fromEl.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'flybox';
  box.innerHTML = `<svg viewBox="0 0 64 48" aria-hidden="true">
    <rect x="6" y="18" width="52" height="27" rx="3" fill="#e9e3d8"/>
    <rect x="6" y="18" width="52" height="6" fill="${cols?.[0] || '#ff5a1f'}"/>
    <rect x="6" y="38" width="52" height="3" fill="${cols?.[1] || '#1b0e07'}" opacity=".85"/>
    <g class="lid"><rect x="3" y="10" width="58" height="10" rx="3" fill="#ff5a1f"/><rect x="25" y="13" width="14" height="4" rx="2" fill="#1b0e07" opacity=".5"/></g>
  </svg>`;
  document.body.appendChild(box);
  const x0 = a.left + a.width / 2 - 32, y0 = a.top - 36;
  const x1 = b.left + b.width / 2 - 32, y1 = b.top + b.height / 2 - 24;
  gsap.set(box, { x: x0, y: y0 });
  gsap.timeline({ onComplete: () => box.remove() })
    .from(box, { scale: 0.4, autoAlpha: 0, duration: 0.3, ease: 'enter' })
    .fromTo(box.querySelector('.lid'), { y: -14, rotation: -20, svgOrigin: '6 14' }, { y: 0, rotation: 0, duration: 0.3, ease: 'enter' }, '-=0.05')
    .to(box, {
      motionPath: { path: [{ x: x0, y: y0 }, { x: (x0 + x1) / 2, y: Math.min(y0, y1) - 130 }, { x: x1, y: y1 }], curviness: 1.3 },
      scale: 0.42, duration: 0.85, ease: 'io',
    })
    .to(box, { autoAlpha: 0, duration: 0.15 }, '-=0.12');
}

/* ---------- toast ---------- */
let toastTimer = 0;
function toast(msg, label, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${msg}</span>${label ? `<button type="button">${label}</button>` : ''}`;
  if (label) el.querySelector('button').addEventListener('click', () => { hideToast(); action(); });
  el.style.pointerEvents = 'auto';
  gsap.fromTo(el, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: reduced ? 0 : 0.4, ease: 'enter', overwrite: true });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 4200);
}
function hideToast() {
  const el = $('#toast');
  el.style.pointerEvents = 'none';
  gsap.to(el, { autoAlpha: 0, y: 8, duration: reduced ? 0 : 0.25, ease: 'ui', overwrite: true });
}

/* ==================================================================
   Couleurs 3D
================================================================== */
function colorTo(mat, cols, instant) {
  if (!S3) return;
  const u = mat.userData.u;
  [u.uUpper.value, u.uAccent.value, u.uSole.value].forEach((c, i) => {
    const to = S3.color(cols[i]);
    if (instant || reduced) c.copy(to);
    else gsap.to(c, { r: to.r, g: to.g, b: to.b, duration: 0.7, ease: 'ui', overwrite: true });
  });
}

/* ==================================================================
   Cabine d'essayage
================================================================== */
const cab = { open: false, product: null, angle: 'profil', back: null };
const ANGLES = {
  profil: { yaw: 0, pitch: 0.07, dist: 0.95, sole: 0, lift: 0 },
  troisquarts: { yaw: 0.66, pitch: 0.36, dist: 0.92, sole: 0, lift: 0 },
  dessus: { yaw: 0.06, pitch: 1.2, dist: 0.86, sole: 0, lift: 0 },
  semelle: { yaw: 0, pitch: 0.05, dist: 0.95, sole: 1, lift: 1 },
};

function fallbackShoe(el, cols) {
  let sw = $('.niche__swatch', el);
  if (!sw) { sw = document.createElement('span'); sw.className = 'niche__swatch'; el.prepend(sw); }
  sw.style.cssText = `--u:${cols[0]};--a:${cols[1]};--s:${cols[2]};width:56%;top:46%`;
}

function setCabProduct(p, animate) {
  cab.product = p;
  $('#cab-name').textContent = `Sillage ${p.name}`;
  $('#cab-price').textContent = euro(p.price);
  $('#cab-desc').textContent = `${p.desc}.`;
  $('#cab-rayon').textContent = `Cabine d'essayage · Rayon ${CATS[p.cat].rayon}`;
  $('#cab-way').textContent = p.name;
  $('#cab-stock').textContent = p.soldOut.length ? `${SIZES.length - p.soldOut.length} pointures sur ${SIZES.length}` : 'Toutes les pointures';
  $$('#cab-ways input').forEach((i) => { i.checked = i.value === p.id; });
  $$('#cab-sizes input').forEach((i) => { i.checked = false; i.disabled = p.soldOut.includes(+i.value); });
  $('#cab-error').hidden = true;
  if (!S3) { fallbackShoe($('#cabine-view'), p.cols); return; }
  const st = S3.stage;
  if (!animate || reduced) { colorTo(st.mat, p.cols, true); return; }
  gsap.timeline()
    .to(st, { lift: 0.6, duration: 0.35, ease: 'ui' })
    .to(st, { spin: st.spin + Math.PI * 2, duration: 1.15, ease: 'io' }, 0)
    .add(() => colorTo(st.mat, p.cols), 0.3)
    .to(st, { lift: cab.angle === 'semelle' ? 1 : 0, duration: 0.55, ease: 'enter' }, 0.7);
}

function setAngle(name, instant) {
  cab.angle = name;
  $$('.cabine__angles button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.angle === name)));
  if (!S3) return;
  const st = S3.stage, a = ANGLES[name];
  const d = instant || reduced ? 0 : 1.1;
  gsap.to(st.orbit, { yaw: a.yaw, pitch: a.pitch, dist: a.dist, duration: d, ease: 'io', overwrite: 'auto' });
  gsap.to(st, { sole: a.sole, lift: a.lift, duration: d, ease: 'io', overwrite: 'auto' });
  const still = name === 'semelle' || name === 'dessus';
  st.auto = !still;
  if (still) gsap.to(st, { spin: Math.round(st.spin / (Math.PI * 2)) * Math.PI * 2, duration: d, ease: 'io' });
}

function flyImage(img) {
  if (!img || img.hidden || !img.src || reduced) return;
  const r = img.getBoundingClientRect();
  const v = $('#cabine-view').getBoundingClientRect();
  const clone = img.cloneNode();
  clone.removeAttribute('class');
  clone.removeAttribute('hidden');
  Object.assign(clone.style, {
    position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
    zIndex: 120, objectFit: 'contain', pointerEvents: 'none', margin: 0,
  });
  document.body.appendChild(clone);
  const tw = Math.min(v.width * 0.7, 760), th = tw * 0.75;
  gsap.to(clone, {
    x: v.left + (v.width - tw) / 2 - r.left, y: v.top + (v.height - th) / 2 - r.top,
    scale: tw / r.width, transformOrigin: '0 0', duration: 0.85, ease: 'io',
  });
  gsap.to(clone, { autoAlpha: 0, duration: 0.4, delay: 0.62, ease: 'ui', onComplete: () => clone.remove() });
}

function openCabine(id, originImg) {
  const p = byId(id) || byId(FEATURED);
  closeMenu();
  if (cab.open) { setCabProduct(p, true); return; }
  cab.open = true;
  cab.back = document.activeElement;
  setCabProduct(p, false);
  const el = $('#cabine');
  el.hidden = false;
  lock(true);
  setAngle('profil', true);
  if (S3) {
    S3.stage.auto = true;
    pickView();
  }
  const tl = gsap.timeline();
  tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: reduced ? 0 : 0.35, ease: 'ui' });
  if (!reduced) {
    if (S3) {
      S3.stage.orbit.dist = 1.75;
      S3.stage.drop = 0.3;
      tl.to(S3.stage.orbit, { dist: ANGLES.profil.dist, duration: 1.4, ease: 'enter' }, 0.05)
        .to(S3.stage, { drop: 0, duration: 0.95, ease: 'enter' }, 0.15)
        .fromTo(S3.renderer.domElement, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'ui', clearProps: 'opacity' }, 0.12);
    }
    tl.fromTo('.cabine__panel', { xPercent: 6, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: 0.6, ease: 'enter' }, 0.1)
      .from('.cabine__panel .st', { y: 12, autoAlpha: 0, duration: 0.52, stagger: 0.05, ease: 'enter' }, 0.2)
      .from('.cabine__angles, #cabine .stage-hint', { y: 12, autoAlpha: 0, duration: 0.5, stagger: 0.08, ease: 'enter' }, 0.5);
    flyImage(originImg);
  }
  $('#cab-close').focus({ preventScroll: true });
}

function closeCabine() {
  if (!cab.open) return;
  const el = $('#cabine');
  gsap.to(el, {
    autoAlpha: 0, duration: reduced ? 0 : 0.32, ease: 'ui',
    onComplete: () => {
      el.hidden = true;
      cab.open = false;
      lock(false);
      pickView();
      cab.back?.focus?.({ preventScroll: true });
    },
  });
}

function addFromCabine() {
  const sel = $('#cab-sizes input:checked');
  if (!sel) {
    $('#cab-error').hidden = false;
    if (!reduced) gsap.fromTo('#cab-sizes', { x: -8 }, { x: 0, duration: 0.45, ease: 'enter' });
    $('#cab-sizes input:not(:disabled)')?.focus();
    return;
  }
  const p = cab.product;
  addToCart({ key: `${p.id}-${sel.value}`, id: p.id, name: p.name, desc: p.desc, price: p.price, size: +sel.value, cols: p.cols });
  flyToCart($('#cab-add'), p.cols);
  toast(`Sillage ${p.name}, pointure ${sel.value}, ajoutée au panier.`, 'Voir le panier', openCart);
}

/* ---------- rotation à la main (Draggable + inertie) ---------- */
function setupDrag(viewEl, getTarget) {
  const proxy = document.createElement('div');
  proxy.style.cssText = 'position:absolute;width:1px;height:1px;visibility:hidden;pointer-events:none';
  viewEl.appendChild(proxy);
  let start = 0, x0 = 0;
  const apply = (self) => { const t = getTarget(); if (t) t.spin = start + (self.x - x0) * 0.011; };
  Draggable.create(proxy, {
    trigger: viewEl, type: 'x', inertia: true, allowContextMenu: true, minimumMovement: 4,
    onPress() {
      const t = getTarget(); if (!t) return;
      gsap.killTweensOf(t, 'spin');
      start = t.spin; x0 = this.x; t.dragging = true;
    },
    onDrag() { apply(this); },
    onThrowUpdate() { apply(this); },
    onRelease() { const t = getTarget(); if (t && !this.tween) t.dragging = false; },
    onThrowComplete() { const t = getTarget(); if (t) t.dragging = false; },
  });
}

/* ==================================================================
   Atelier
================================================================== */
const custom = { ...CUSTOM_DEFAULT };
const customCols = () => ['upper', 'accent', 'sole'].map((k) => PARTS[k].options.find((o) => o.name === custom[k]).hex);
const FOCUS = {
  upper: { yaw: 0.55, pitch: 0.6, dist: 0.74 },
  accent: { yaw: 0.06, pitch: 0.14, dist: 0.7 },
  sole: { yaw: 0.4, pitch: -0.06, dist: 0.76 },
  idle: { yaw: 0.42, pitch: 0.24, dist: 0.8 },
};

function focusPart(key) {
  if (!S3) return;
  gsap.to(S3.atelier.orbit, { ...FOCUS[key], duration: reduced ? 0 : 1.1, ease: 'io', overwrite: 'auto' });
}

function refreshAtelier(animate) {
  const cols = customCols();
  Object.keys(custom).forEach((k) => { $(`[data-part-val="${k}"]`).textContent = custom[k]; });
  if (S3) colorTo(S3.atelier.mat, cols, !animate);
  else fallbackShoe($('.atelier__stage'), cols);
}

function randomize() {
  Object.entries(PARTS).forEach(([k, part]) => {
    const opts = part.options.filter((o) => o.name !== custom[k]);
    custom[k] = opts[Math.floor(Math.random() * opts.length)].name;
    const input = $(`input[name="part-${k}"][value="${custom[k]}"]`);
    if (input) input.checked = true;
  });
  refreshAtelier(true);
  if (S3 && !reduced) {
    focusPart('idle');
    gsap.to(S3.atelier, { spin: S3.atelier.spin + Math.PI * 2, duration: 1.2, ease: 'io' });
  }
}

function addCustom(e) {
  e.preventDefault();
  const sel = $('#atelier-size');
  if (!sel.value) {
    $('#atelier-error').hidden = false;
    sel.setAttribute('aria-invalid', 'true');
    sel.focus();
    return;
  }
  $('#atelier-error').hidden = true;
  sel.removeAttribute('aria-invalid');
  const cols = customCols();
  const desc = `${custom.upper}, ${custom.accent}, ${custom.sole}`;
  addToCart({
    key: `custom-${custom.upper}-${custom.accent}-${custom.sole}-${sel.value}`,
    id: 'custom', custom: true, name: 'sur mesure', desc, price: CUSTOM_PRICE, size: +sel.value, cols,
  });
  flyToCart(e.submitter || $('#atelier-form [type="submit"]'), cols);
  toast(`Sillage sur mesure (${desc}), pointure ${sel.value}, ajoutée au panier.`, 'Voir le panier', openCart);
}

/* ==================================================================
   Mur : filtres (Flip) + allumage des niches
================================================================== */
function setFilter(cat) {
  const cards = $$('.niche');
  $$('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.filter === cat)));
  const state = reduced ? null : Flip.getState(cards);
  cards.forEach((c) => { c.hidden = !(cat === 'all' || c.dataset.cat === cat); });
  if (!state) return;
  Flip.from(state, {
    duration: 0.65, ease: 'enter', scale: true, absolute: true,
    onEnter: (els) => gsap.fromTo(els, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'enter' }),
    onLeave: (els) => gsap.to(els, { opacity: 0, scale: 0.92, duration: 0.3, ease: 'ui' }),
  });
}

function wallMoment() {
  if (reduced) return;
  const cards = $$('.niche');
  gsap.set($$('.niche__led'), { opacity: 0 });
  gsap.set($$('.niche__glow'), { opacity: 0 });
  gsap.set($$('.niche__img, .niche__swatch'), { '--lit': 0 });
  ScrollTrigger.create({
    trigger: '#grid', start: 'top 72%', once: true,
    onEnter: () => {
      const tl = gsap.timeline();
      cards.forEach((c, i) => {
        const at = (i % 4) * 0.09 + Math.floor(i / 4) * 0.16;
        tl.to($('.niche__led', c), { opacity: 1, duration: 0.34, ease: 'steps(4)' }, at)
          .to($('.niche__glow', c), { opacity: 1, duration: 0.9, ease: 'enter' }, at + 0.1)
          .to($$('.niche__img, .niche__swatch', c), { '--lit': 1, duration: 1.1, ease: 'enter' }, at + 0.06);
      });
    },
  });
}

/* ==================================================================
   Parcours dans la boutique (ScrollTrigger)
================================================================== */
const HUD_LABELS = ['Entrée', 'Rayon 01 · Classiques', 'Rayon 02 · Saison', 'Rayon 03 · Éditions', 'Atelier', 'Le mur'];
let hudIdx = -1;

function buildWalk(s3) {
  const st = s3.state;
  const STOPS = s3.walk.stops;
  const panels = $$('.chapter');
  const tl = gsap.timeline({ defaults: { ease: 'none' } });
  tl.to('#hero', { autoAlpha: 0, y: -28, duration: 0.45, ease: 'ui' }, 0)
    .to('#scrollcue', { autoAlpha: 0, duration: 0.25 }, 0)
    .to(st, { walkT: STOPS[1], duration: 1.3, ease: 'power1.inOut' }, 0)
    .to(st, { doors: 1, duration: 0.7, ease: 'power2.inOut' }, 0.45)
    .to('#walk-hud', { autoAlpha: 1, duration: 0.3 }, 0.7);
  const TRAVEL = 1.15, DWELL = 1.0;
  const bayOf = [0, 1, 2, null, 3];
  let t = 1.3;
  panels.forEach((panel, i) => {
    tl.to(st, { walkT: STOPS[i + 2], duration: TRAVEL, ease: 'power2.inOut' }, t);
    if (bayOf[i] !== null) tl.to(st.bays[bayOf[i]], { boost: 1, duration: 0.7, ease: 'power1.out' }, t + TRAVEL * 0.35);
    tl.addLabel(`ch${i}`, t + TRAVEL);
    tl.fromTo(panel, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.32, ease: 'enter' }, t + TRAVEL - 0.22);
    if (i < panels.length - 1) tl.to(panel, { autoAlpha: 0, y: -14, duration: 0.26, ease: 'ui' }, t + TRAVEL + DWELL - 0.12);
    t += TRAVEL + DWELL;
  });
  walkTl = tl;
  const bar = $('#walk-bar');
  walkST = ScrollTrigger.create({
    trigger: '#boutique',
    start: () => `top ${navH()}px`,
    end: 'bottom bottom',
    scrub: 0.9,
    animation: tl,
    invalidateOnRefresh: true,
    onUpdate: (self) => { bar.style.transform = `scaleX(${self.progress.toFixed(4)})`; },
  });
}

let mmCam = null, hudLabelEl = null, mmBays = null;
let prevCamTf = '';
const prevBayOn = [false, false, false, false];
function updateHud() {
  if (!S3 || S3.active !== 'walk' || !S3.running) return;
  if (!mmCam) { mmCam = $('#mm-cam'); hudLabelEl = $('#walk-hud-label'); mmBays = $$('.mm-bay'); }
  const c = S3.walk.cameraInfo();
  const x = 60 + c.x * 6.6, y = 12 + (c.z + 16) * 6.6;
  const tf = `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((c.yaw * 180) / Math.PI).toFixed(1)})`;
  if (tf !== prevCamTf) { prevCamTf = tf; mmCam.setAttribute('transform', tf); }
  if (walkTl) {
    const time = walkTl.time();
    let idx = 0;
    for (let i = 0; i < 5; i++) if (time >= walkTl.labels[`ch${i}`] - 0.6) idx = i + 1;
    if (idx !== hudIdx) { hudIdx = idx; hudLabelEl.textContent = HUD_LABELS[idx]; }
  }
  mmBays.forEach((r, i) => {
    const on = S3.state.bays[i].boost > 0.5;
    if (on !== prevBayOn[i]) { prevBayOn[i] = on; r.classList.toggle('is-on', on); }
  });
}

// Décentre l'objectif pour que la façade se place à côté du texte d'accueil
function updateFraming() {
  if (!S3) return;
  const view = $('#view-walk').getBoundingClientRect();
  const hero = $('#hero');
  const r = hero.getBoundingClientRect();
  const y = Number(gsap.getProperty(hero, 'y')) || 0;
  if (view.width / view.height >= 0.85) {
    const textRight = (r.right - view.left + 32) / view.width;
    const center = Math.min(0.76, (textRight + 1) / 2);
    S3.state.shiftX = Math.max(0, 2 * center - 1);
    S3.state.shiftY = 0;
  } else {
    const bar = $('#phonebar').offsetHeight || 0;
    const textBottom = (r.bottom - y - view.top + 16) / view.height;
    const floor = 1 - bar / view.height;
    const center = Math.min(0.8, (textBottom + floor) / 2);
    S3.state.shiftY = Math.max(0, 2 * center - 1);
    S3.state.shiftX = 0;
  }
}

function walkTo(label) {
  if (!walkST || !walkTl) { scrollToEl('#mur'); return; }
  const pos = walkST.start + (walkST.end - walkST.start) * (walkTl.labels[label] / walkTl.duration());
  gsap.to(window, { scrollTo: pos, duration: reduced ? 0 : 2.6, ease: 'io' });
}

/* ---------- survol des paires dans la boutique ---------- */
function setupWalkPointer(s3) {
  const view = $('#view-walk');
  let pending = 0, evt = null;
  const process = () => {
    pending = 0;
    if (!evt || s3.active !== 'walk') return;
    if (fine) {
      s3.state.look.x = (evt.clientX / window.innerWidth) * 2 - 1;
      s3.state.look.y = (evt.clientY / window.innerHeight) * 2 - 1;
    }
    const hit = s3.pick(evt.clientX, evt.clientY);
    s3.setHover(hit ? hit.index : -1);
    const p = hit && byId(hit.id);
    cursorLabel(p ? `Essayer · ${p.name} · ${euro(p.price)}` : null);
    view.style.cursor = p ? 'pointer' : '';
  };
  view.addEventListener('pointermove', (e) => { evt = e; if (!pending) pending = requestAnimationFrame(process); });
  view.addEventListener('pointerleave', () => {
    s3.setHover(-1); cursorLabel(null);
    s3.state.look.x = 0; s3.state.look.y = 0;
  });
  view.addEventListener('click', (e) => {
    const hit = s3.pick(e.clientX, e.clientY);
    if (hit) openCabine(hit.id);
  });
}

/* ---------- curseur contextuel ---------- */
let cursorOn = false;
const cursorEl = $('#cursor');
const cursorText = $('#cursor-label');
const qx = gsap.quickTo(cursorEl, 'x', { duration: 0.35, ease: 'power3' });
const qy = gsap.quickTo(cursorEl, 'y', { duration: 0.35, ease: 'power3' });
if (fine) window.addEventListener('pointermove', (e) => { qx(e.clientX); qy(e.clientY); }, { passive: true });
function cursorLabel(text) {
  if (!fine) return;
  if (text) {
    cursorText.textContent = text;
    if (!cursorOn) { cursorOn = true; gsap.to(cursorText, { opacity: 1, scale: 1, duration: 0.25, ease: 'enter', overwrite: true }); }
  } else if (cursorOn) {
    cursorOn = false;
    gsap.to(cursorText, { opacity: 0, scale: 0.6, duration: 0.2, ease: 'ui', overwrite: true });
  }
}
function dragCursor(el) {
  el.addEventListener('pointermove', (e) => cursorLabel(e.target.closest('button') ? null : 'Glisser pour tourner'));
  el.addEventListener('pointerleave', () => cursorLabel(null));
}

/* ==================================================================
   Choix de la vue 3D active (un seul canvas, déplacé)
================================================================== */
const vis = { walk: false, atelier: false };
function pickView() {
  if (!S3) return;
  if (cab.open) S3.setView('stage', $('#cabine-view'));
  else if (vis.atelier) S3.setView('atelier', $('#view-atelier'));
  else if (vis.walk) S3.setView('walk', $('#view-walk'));
  else S3.pause();
}
function observeViews() {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { vis[en.target.dataset.view] = en.isIntersecting; });
    pickView();
  });
  io.observe($('#view-walk'));
  io.observe($('#view-atelier'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) S3.pause(); else pickView(); });
}

/* ==================================================================
   Navigation
================================================================== */
function scrollToEl(sel) {
  const el = $(sel);
  if (!el) return;
  const y = sel === '#boutique' ? 0 : el.getBoundingClientRect().top + window.scrollY - navH();
  const dist = Math.abs(y - window.scrollY);
  gsap.to(window, { scrollTo: y, duration: reduced ? 0 : Math.min(1.8, 0.6 + dist / 5000), ease: 'io' });
}

function toggleMenu(force) {
  const btn = $('#menu-btn'), menu = $('#menu');
  const open = typeof force === 'boolean' ? force : menu.hidden;
  if (open === !menu.hidden) return;
  btn.setAttribute('aria-expanded', String(open));
  btn.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  if (open) {
    menu.hidden = false;
    lock(true);
    if (!reduced) gsap.fromTo('#menu nav a, #menu .btn', { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.45, stagger: 0.04, ease: 'enter' });
  } else {
    menu.hidden = true;
    lock(false);
  }
}
const closeMenu = () => toggleMenu(false);

function setupNavSpy() {
  ['boutique', 'mur', 'atelier', 'infos'].forEach((id) => {
    ScrollTrigger.create({
      trigger: `#${id}`, start: 'top center', end: 'bottom center',
      onToggle: (self) => { if (self.isActive) $$('[data-nav]').forEach((a) => a.setAttribute('aria-current', String(a.dataset.nav === id))); },
    });
  });
}

/* ---------- focus piégé dans les dialogues ---------- */
function trapFocus(e) {
  const dlg = !$('#cart').hidden ? $('#cart .cart__panel') : cab.open ? $('#cabine') : !$('#menu').hidden ? $('#menu') : null;
  if (!dlg) return;
  const f = $$('a[href], button:not([disabled]), input:not([disabled]):not([type="radio"]), input[type="radio"]:checked, select, [tabindex="0"]', dlg)
    .filter((el) => el.getClientRects().length && !el.closest('[hidden]'));
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/* ==================================================================
   Écouteurs
================================================================== */
function bindUI() {
  document.addEventListener('click', (e) => {
    const t = e.target;
    const oc = t.closest('[data-open-cabine]');
    if (oc) { openCabine(oc.dataset.openCabine, $('.niche__img:not([hidden])', oc)); return; }
    if (t.closest('[data-open-cart]')) { openCart(); return; }
    const closer = t.closest('[data-close-cart]');
    if (closer) closeCart();
    const gf = t.closest('[data-goto-filter]');
    if (gf) { setFilter(gf.dataset.gotoFilter); scrollToEl('#mur'); return; }
    const chip = t.closest('.chip');
    if (chip) { setFilter(chip.dataset.filter); return; }
    const ang = t.closest('[data-angle]');
    if (ang) { setAngle(ang.dataset.angle); return; }
    const a = t.closest('a[href^="#"]');
    if (a && a.getAttribute('href').length > 1 && $(a.getAttribute('href'))) {
      e.preventDefault();
      closeMenu();
      if (cab.open) closeCabine();
      scrollToEl(a.getAttribute('href'));
    }
  });

  $('#menu-btn').addEventListener('click', () => toggleMenu());
  $('#walk-start').addEventListener('click', () => walkTo('ch0'));
  $('#cab-close').addEventListener('click', closeCabine);
  $('#cab-add').addEventListener('click', addFromCabine);
  $('#cab-ways').addEventListener('change', (e) => setCabProduct(byId(e.target.value), true));
  $('#cab-sizes').addEventListener('change', () => { $('#cab-error').hidden = true; });
  $('#checkout').addEventListener('click', checkout);
  $('#pay').addEventListener('click', pay);
  $('#back-to-cart').addEventListener('click', () => showCaisse(false));

  $('#cart-list').addEventListener('click', (e) => {
    const li = e.target.closest('.cart-item');
    if (!li) return;
    const item = cart.find((i) => i.key === li.dataset.key);
    if (!item) return;
    if (e.target.closest('[data-remove]')) { removeItem(item.key, li); return; }
    const q = e.target.closest('[data-qty]');
    if (q) {
      item.qty += Number(q.dataset.qty);
      if (item.qty <= 0) { item.qty = 1; removeItem(item.key, li); return; }
      saveCart(); renderCart(); updateCount(true);
    }
  });

  $('#parts').addEventListener('change', (e) => {
    const input = e.target;
    if (!input.name || !input.name.startsWith('part-')) return;
    const key = input.name.slice(5);
    custom[key] = input.value;
    refreshAtelier(true);
    focusPart(key);
  });
  $('#atelier-random').addEventListener('click', randomize);
  $('#atelier-form').addEventListener('submit', addCustom);
  $('#atelier-size').addEventListener('change', (e) => {
    if (e.target.value) { $('#atelier-error').hidden = true; e.target.removeAttribute('aria-invalid'); }
  });

  $('#newsletter').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.email;
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.value.trim());
    $('#nl-error').hidden = ok;
    input.setAttribute('aria-invalid', String(!ok));
    if (!ok) { input.focus(); return; }
    e.target.querySelector('.btn').hidden = true;
    input.closest('.field').hidden = true;
    const msg = $('#nl-ok');
    msg.hidden = false;
    if (!reduced) gsap.from(msg, { y: 10, autoAlpha: 0, duration: 0.45, ease: 'enter' });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#cart').hidden) closeCart();
      else if (cab.open) closeCabine();
      else closeMenu();
    }
    if (e.key === 'Tab') trapFocus(e);
  });

  dragCursor($('#cabine-view'));
  dragCursor($('#view-atelier'));
  gsap.set('#toast', { xPercent: -50 });
}

/* ==================================================================
   Entrée en scène
================================================================== */
function heroEnter() {
  const tl = gsap.timeline();
  const split = SplitText.create('.hero__title', { type: 'lines', mask: 'lines' });
  tl.from(split.lines, { yPercent: 108, duration: 0.7, stagger: 0.08, ease: 'enter', onComplete: () => split.revert() })
    .from(['.hero .eyebrow', '.hero__sub', '.hero__actions', '.hero__facts'], { y: 12, autoAlpha: 0, duration: 0.52, stagger: 0.06, ease: 'enter' }, 0.12);
  return tl;
}

function intro(s3) {
  const shutter = $('#shutter');
  const st = s3 && s3.state;
  if (reduced) {
    shutter.classList.add('is-gone');
    if (st) { Object.assign(st, { neon: 1, led: 1, spots: 1, street: 1 }); st.bays.forEach((b) => { b.base = 1; }); }
    return;
  }
  const tl = gsap.timeline();
  tl.to('#shutter-pct, #shutter-status', { autoAlpha: 0, duration: 0.25 })
    .to('.shutter__spill', { scaleX: 1, duration: 0.45, ease: 'ui' }, 0)
    .to(shutter, { yPercent: -100, duration: 1.5, ease: 'io' }, 0.25)
    .add(() => shutter.classList.add('is-gone'));
  if (st) {
    st.settle = 1;
    tl.to(st, { street: 1, duration: 0.6, ease: 'ui' }, 0.35)
      .to(st, { settle: 0, duration: 1.9, ease: 'enter' }, 0.45)
      .to(st, { neon: 0.6, duration: 0.05, repeat: 3, yoyo: true, ease: 'none' }, 0.95)
      .to(st, { neon: 1, duration: 0.3, ease: 'ui' }, 1.2)
      .to(st, { led: 1, duration: 1.4, ease: 'power1.inOut' }, 0.95)
      .to(st, { spots: 1, duration: 0.9, ease: 'ui' }, 1.05)
      .to(st.bays, { base: 1, duration: 0.8, stagger: 0.16, ease: 'ui' }, 1.15);
  }
  tl.add(heroEnter(), 1.1);
}

/* ==================================================================
   Démarrage
================================================================== */
function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) { return false; }
}

async function boot() {
  renderGrid();
  renderControls();
  renderCart();
  updateCount();
  bindUI();

  const pct = { v: 0 };
  let target = 0;
  const setPct = (p) => {
    target = Math.max(target, Math.min(1, p));
    gsap.to(pct, {
      v: target * 100, duration: 0.5, ease: 'ui', overwrite: true,
      onUpdate: () => { $('#shutter-pct').textContent = `${Math.round(pct.v)} %`; },
    });
  };
  setPct(0.04);
  const slow = setTimeout(() => {
    $('#shutter-status').textContent = 'Connexion lente : la boutique arrive';
    $('#shutter-skip').hidden = false;
  }, 9000);
  const skip = new Promise((res) => $('#shutter-skip').addEventListener('click', () => res('skip'), { once: true }));

  let s3 = null;
  try {
    if (!webglOK()) throw new Error('WebGL indisponible');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    $('#view-walk').prepend(canvas);
    const { createStore } = await import('./store3d.js');
    const coarse = matchMedia('(pointer: coarse)').matches;
    const quality = coarse || window.innerWidth < 760 || (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high';
    const res = await Promise.race([
      createStore({ canvas, products: PRODUCTS, quality, onProgress: (p) => setPct(0.08 + p * 0.8) }),
      skip,
    ]);
    if (res === 'skip') throw new Error('Visite sans 3D');
    s3 = res;
    S3 = s3;
    setPct(0.9);
    for (const p of PRODUCTS) {
      thumbs[p.id] = s3.renderThumb(p.cols, { restore: false });
      await yieldTask();
    }
    s3.resize();
    applyThumbs();
    setPct(1);
  } catch (err) {
    console.warn('[Empeigne] boutique 2D :', err && err.message);
    root.classList.add('no-3d');
    $('#view-walk canvas')?.remove();
    S3 = null; s3 = null;
  }
  clearTimeout(slow);
  await document.fonts.ready;
  await wait(380);

  if (s3) {
    s3.setView('walk', $('#view-walk'));
    if (!reduced) buildWalk(s3);
    setupWalkPointer(s3);
    setupDrag($('#cabine-view'), () => S3 && S3.stage);
    setupDrag($('#view-atelier'), () => S3 && S3.atelier);
    colorTo(s3.atelier.mat, customCols(), true);
    observeViews();
    gsap.ticker.add(updateHud);
    updateFraming();
    ScrollTrigger.addEventListener('refresh', updateFraming);
  } else {
    refreshAtelier(false);
  }
  wallMoment();
  setupNavSpy();
  ScrollTrigger.refresh();
  intro(s3);
}

boot();
