import { hpView } from './view-model.js';

export const categoryIcons = {
  Favorites: 'star', Weapons: 'fist-raised', Spells: 'wand-magic-sparkles', Features: 'gem',
  Resources: 'hourglass-half', Utility: 'compass', Checks: 'dice-d20', Items: 'briefcase', linked: 'link',
  action: 'bolt', bonus: 'plus', reaction: 'reply', none: 'circle', special: 'wand-sparkles', other: 'ellipsis'
};

const distances = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
export const formatDistance = n => Number.isFinite(n) ? distances.format(n) : '—';

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

export function append(node, ...children) {
  node.append(...children.filter(Boolean));
  return node;
}

export function icon(name, cls = '') {
  const node = el('i', 'fa-solid fa-' + name + ' ' + cls);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export function button(label, click, { className = '', iconName, iconOnly, disabled, pressed, key } = {}) {
  const node = el('button', 'pw-button ' + className);
  node.type = 'button';
  node.disabled = Boolean(disabled);
  if (iconName) node.append(icon(iconName));
  if (iconOnly) node.setAttribute('aria-label', label);
  else node.append(el('span', '', label));
  node.title = label;
  if (pressed != null) node.setAttribute('aria-pressed', String(pressed));
  if (key) node.dataset.focus = key;
  node.onclick = click;
  return node;
}

export function labelIcon(name, cls, text) {
  return append(el('span', cls), icon(name), el('span', '', text));
}

export function image(src, cls) {
  const node = el('img', cls);
  node.alt = '';
  node.draggable = false;
  if (src) node.src = src;
  return node;
}

export function field(label, choices, value, change, key = label) {
  const node = el('select');
  node.dataset.focus = key;
  for (const [id, title] of choices) {
    const option = el('option', '', title);
    option.value = id;
    node.append(option);
  }
  node.value = value;
  node.onchange = () => change(node.value);
  return append(el('label', 'pw-field'), el('span', '', label), node);
}

export function stat(name, value, cls = '') {
  return append(el('div', 'pw-stat ' + cls), el('span', '', name), el('strong', '', value ?? '—'));
}

export function health(actor) {
  const hp = hpView(actor);
  const node = el('div', 'pw-health');
  const normal = el('div', 'pw-hp-bar pw-hp-normal');
  const fill = el('span');
  fill.style.width = hp.percent + '%';
  normal.append(fill);
  normal.setAttribute('aria-hidden', 'true');
  const numbers = append(el('div', 'pw-hp-num'), el('b', '', hp.current), el('span', '', ' / ' + hp.max + ' HP'));
  const bars = append(el('div', 'pw-hp-bars'), normal);
  if (hp.temp) {
    const temp = el('div', 'pw-hp-bar pw-hp-buffer');
    const buffer = el('span');
    buffer.style.width = Math.min(100, hp.max ? hp.temp / hp.max * 100 : 100) + '%';
    temp.append(buffer);
    temp.setAttribute('aria-hidden', 'true');
    bars.append(temp);
    numbers.append(el('b', 'pw-temp', '+' + hp.temp));
    numbers.lastChild.title = '临时 HP ' + hp.temp;
    numbers.lastChild.setAttribute('aria-label', '临时 HP ' + hp.temp);
  }
  return append(node, numbers, bars);
}

export function plainText(html, { secrets = true } = {}) {
  if (!html || typeof html !== 'string') return '';
  // A template's contents are inert. Only text leaves the template.
  const template = document.createElement('template');
  template.innerHTML = html.replace(/<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/gi, '\n');
  const excluded = secrets ? 'script,style' : 'script,style,.secret,[data-visibility="gm"],[data-visibility="owner"]';
  template.content.querySelectorAll(excluded).forEach(node => node.remove());
  return (template.content.textContent ?? '').trim();
}

export function section(title, ...body) {
  return append(el('section', 'pw-section'), el('h3', '', title), ...body);
}
