const svg = {
  width: 14,
  height: 14,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 1.5,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': true,
} as const

export const Logo = () => (
  <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#5e6ad2" />
    <path
      d="M10 8v16h13"
      fill="none"
      stroke="#fff"
      stroke-width="3.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path d="M16 12.5h7" stroke="#a9f0bc" stroke-width="3.5" stroke-linecap="round" />
  </svg>
)
export const Search = () => (
  <svg {...svg}>
    <circle cx="7" cy="7" r="4" />
    <path d="M10 10l3.5 3.5" />
  </svg>
)
export const Plus = () => (
  <svg {...svg}>
    <path d="M8 3v10M3 8h10" />
  </svg>
)
export const Gear = () => (
  <svg {...svg}>
    <circle cx="8" cy="8" r="2.2" />
    <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
  </svg>
)
export const Branch = () => (
  <svg {...svg}>
    <circle cx="4" cy="4" r="1.7" />
    <circle cx="4" cy="12" r="1.7" />
    <circle cx="12" cy="5" r="1.7" />
    <path d="M4 5.7v4.6M12 6.7c0 3-4 2.6-8 4" />
  </svg>
)
export const Close = () => (
  <svg {...svg}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
)
export const Pencil = () => (
  <svg {...svg}>
    <path d="M10.5 3.5l2 2L5 13H3v-2z" />
  </svg>
)
export const Trash = () => (
  <svg {...svg}>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8" />
  </svg>
)
export const Play = () => (
  <svg {...svg}>
    <path d="M5 3.5v9l7-4.5z" />
  </svg>
)
export const Chevron = ({ open }: { open: boolean }) => (
  <svg {...svg}>
    <path d={open ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'} />
  </svg>
)
export const Folder = () => (
  <svg {...svg}>
    <path d="M2 4.5V12h12V6H8L6.8 4.5z" />
  </svg>
)
export const FileIcon = () => (
  <svg {...svg}>
    <path d="M4 2h5l3 3v9H4zM9 2v3h3" />
  </svg>
)
export const Check = () => (
  <svg {...svg}>
    <path d="M3.5 8.5l3 3 6-6.5" />
  </svg>
)
export const Sidebar = ({ side }: { side: 'left' | 'right' }) => (
  <svg {...svg}>
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d={side === 'left' ? 'M6 3v10' : 'M10 3v10'} />
  </svg>
)
