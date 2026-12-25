import type { ReactNode } from "react";

const PATHS = {
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  projects: <path d="M3 6h6l2 2h10v11H3z" />,
  models: <path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9" />,
  services: <path d="M4 4h16v7H4zM4 13h16v7H4zM7.500 7.500h.01M7.500 16.500h.01" />,
  library: <path d="M6 3h12v18l-6-4.500L6 21z" />,
  tools: <path d="M4 20l1-4 9-9 3 3-9 9zM14 7l2-2a2.100 2.100 0 0 1 3 3l-2 2" />,
  disk: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9h-9z" />
      <path d="M15.500 3.700a9 9 0 0 1 4.800 4.800h-4.800z" />
    </>
  ),
  commit: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M2 12h6M16 12h6" />
    </>
  ),
  grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="2.600" />,
  pin: <path d="M9 3h6l-1 7 4 4H6l4-4zM12 14v7" />,
  search: <path d="M10.500 4a6.500 6.500 0 1 0 0 13a6.500 6.500 0 1 0 0-13M15.500 15.500L20 20" />,
  update: <path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M4 20h16" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      {PATHS[name]}
    </svg>
  );
}

export function Logo() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22">
      <path d="M0 0h22v22H0z" fill="currentColor" />
      <path d="M5.500 5v6.500a5.500 5.500 0 0 0 11 0V5" fill="none" stroke="var(--bg)" strokeWidth="3.500" />
    </svg>
  );
}
