// Lucide icons (https://lucide.dev). Vite keeps only the icons listed here.
// To add an icon: find it on lucide.dev, add its name to the import and to ICONS.
import {
  createElement,
  House,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  BookOpen,
  BookOpenText,
  Library,
  ListOrdered,
  Hash,
  AArrowUp,
  AArrowDown,
  Copy,
  Check,
  Lock,
  Ellipsis,
  Focus,
  Bookmark,
  BookmarkCheck,
  Minus,
  Plus,
  Sun,
  Moon,
  Monitor,
  Eraser,
  Search,
  User,
  Circle,
  RotateCw,
  Vibrate,
  WifiOff,
  Type,
  Undo2,
} from 'lucide';

const ICONS = {
  'house': House,
  'arrow-left': ArrowLeft,
  'arrow-up': ArrowUp,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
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
  'search': Search,
  'user': User,
  'circle': Circle,
  'rotate-cw': RotateCw,
  'vibrate': Vibrate,
  'wifi-off': WifiOff,
  'type': Type,
  'undo-2': Undo2,
};

// Turn every <i data-icon="name"></i> inside `root` into an SVG icon.
export function drawIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const node = ICONS[el.dataset.icon];
    if (!node) return;
    const size = el.dataset.size || 20;
    el.replaceWith(
      createElement(node, {
        width: size,
        height: size,
        'stroke-width': 1.5,
        class: 'icon',
        'aria-hidden': 'true',
      }),
    );
  });
}

// Small helper to write an icon inside an HTML string.
export const icon = (name, size) =>
  `<i data-icon="${name}"${size ? ` data-size="${size}"` : ''}></i>`;
