const PATHS = {
  songs: "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm10-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  sound: "M4 12h2M9 7v10M13 4v16M17 8v8M21 11v2",
  keys: "M3 5h18v14H3zM9 19v-6M15 19v-6M7.5 5v8h3V5M13.5 5v8h3V5",
  room: "M12 3v2M5 7l1.5 1.5M19 7l-1.5 1.5M3 14h2M19 14h2M8 14a4 4 0 0 1 8 0c0 2-1.5 2.5-1.5 4.5h-5C9.500 16.500 8 16 8 14ZM10 21h4",
  record: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Z",
  share: "M12 15V4M8 7.500 12 3.500l4 4M5 12v8h14v-8",
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
