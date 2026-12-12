// Lucide icons, loaded one by one from node_modules (fast, no big bundle).
// To add an icon: import it below and add it to ICONS.
// Names come from https://lucide.dev/icons
import createElement from '../node_modules/lucide/dist/esm/createElement.mjs';
import House from '../node_modules/lucide/dist/esm/icons/house.mjs';
import ArrowLeft from '../node_modules/lucide/dist/esm/icons/arrow-left.mjs';
import ArrowUp from '../node_modules/lucide/dist/esm/icons/arrow-up.mjs';
import ChevronLeft from '../node_modules/lucide/dist/esm/icons/chevron-left.mjs';
import ChevronRight from '../node_modules/lucide/dist/esm/icons/chevron-right.mjs';
import BookOpen from '../node_modules/lucide/dist/esm/icons/book-open.mjs';
import BookOpenText from '../node_modules/lucide/dist/esm/icons/book-open-text.mjs';
import Library from '../node_modules/lucide/dist/esm/icons/library.mjs';
import ListOrdered from '../node_modules/lucide/dist/esm/icons/list-ordered.mjs';
import Hash from '../node_modules/lucide/dist/esm/icons/hash.mjs';
import AArrowUp from '../node_modules/lucide/dist/esm/icons/a-arrow-up.mjs';
import AArrowDown from '../node_modules/lucide/dist/esm/icons/a-arrow-down.mjs';
import Copy from '../node_modules/lucide/dist/esm/icons/copy.mjs';
import Check from '../node_modules/lucide/dist/esm/icons/check.mjs';
import Lock from '../node_modules/lucide/dist/esm/icons/lock.mjs';
import Ellipsis from '../node_modules/lucide/dist/esm/icons/ellipsis.mjs';
import Focus from '../node_modules/lucide/dist/esm/icons/focus.mjs';
import Bookmark from '../node_modules/lucide/dist/esm/icons/bookmark.mjs';
import BookmarkCheck from '../node_modules/lucide/dist/esm/icons/bookmark-check.mjs';
import Minus from '../node_modules/lucide/dist/esm/icons/minus.mjs';
import Eraser from '../node_modules/lucide/dist/esm/icons/eraser.mjs';
import Sun from '../node_modules/lucide/dist/esm/icons/sun.mjs';
import Moon from '../node_modules/lucide/dist/esm/icons/moon.mjs';
import Monitor from '../node_modules/lucide/dist/esm/icons/monitor.mjs';
import Plus from '../node_modules/lucide/dist/esm/icons/plus.mjs';

const ICONS = {
  'house': House,
  'arrow-left': ArrowLeft,
  'arrow-up': ArrowUp,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'book-open': BookOpen,
  'book-open-text': BookOpenText,
  'library': Library,
  'list-ordered': ListOrdered,
  'hash': Hash,
  'a-arrow-up': AArrowUp,
  'a-arrow-down': AArrowDown,
  'copy': Copy,
  'check': Check,
  'lock': Lock,
  'ellipsis': Ellipsis,
  'focus': Focus,
  'bookmark': Bookmark,
  'bookmark-check': BookmarkCheck,
  'minus': Minus,
  'plus': Plus,
  'sun': Sun,
  'moon': Moon,
  'monitor': Monitor,
  'eraser': Eraser,
};

// Turn every <i data-icon="name"></i> inside `root` into an SVG icon.
export function drawIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const node = ICONS[el.dataset.icon];
    if (!node) return;
    const svg = createElement(node, {
      class: 'icon',
      width: el.dataset.size || 20,
      height: el.dataset.size || 20,
      'stroke-width': 1.5,
      'aria-hidden': 'true',
    });
    el.replaceWith(svg);
  });
}

// Small helper to write an icon inside an HTML string.
export const icon = (name, size) =>
  `<i data-icon="${name}"${size ? ` data-size="${size}"` : ''}></i>`;
