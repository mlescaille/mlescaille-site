export const SITE_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Writing', href: '/writing/' },
  { label: 'Projects', href: '/projects/' },
  { label: 'Poetry', href: '/poetry/' },
  { label: 'Speaking & Media', href: '/speaking/' },
  { label: 'About', href: '/about/' },
];

const HOW = 'Answers come from a curated graph, walked one hop at a time. A missing page is said out loud.';

export function askMenus(starters) {
  const questions = (starters || []).filter(question => typeof question === 'string' && question.trim());
  const menus = [
    {
      id: 'file',
      label: 'File',
      items: [
        ...SITE_LINKS.map(link => ({ type: 'link', label: link.label, href: link.href })),
        { type: 'button', label: 'New chat', action: 'new-chat' },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { type: 'button', label: 'Clear chat', action: 'new-chat' },
        { type: 'button', label: 'Copy answer link', action: 'copy-link', when: 'has-link' },
      ],
    },
    {
      id: 'graph',
      label: 'Graph',
      items: [
        { type: 'button', label: 'Entities & edges', action: 'graph' },
        ...(questions.length ? [{ type: 'separator' }] : []),
        ...questions.map(question => ({ type: 'button', label: question, action: 'ask', question })),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        { type: 'button', label: 'How this works', action: 'how', detail: HOW },
        { type: 'link', label: 'About', href: '/about/' },
      ],
    },
  ];
  return menus.filter(menu => menu.items.length > 0);
}

export function visibleItems(items, { hasLink = false } = {}) {
  return (items || []).filter(item => item.type === 'separator' || item.when !== 'has-link' || hasLink);
}

export function nextMenuState(state, action) {
  const open = state?.open ?? null;
  const index = state?.index ?? 0;
  const count = action.count || 0;
  switch (action.type) {
    case 'toggle':
      return open === action.id ? { open: null, index: 0 } : { open: action.id, index: 0 };
    case 'close':
    case 'outside':
    case 'escape':
      return { open: null, index: 0 };
    case 'down':
      if (!open || count < 1) return { open, index };
      return { open, index: (index + 1) % count };
    case 'up':
      if (!open || count < 1) return { open, index };
      return { open, index: (index - 1 + count) % count };
    case 'home':
      return open ? { open, index: 0 } : { open, index };
    case 'end':
      return open && count > 0 ? { open, index: count - 1 } : { open, index };
    default:
      return { open, index };
  }
}
