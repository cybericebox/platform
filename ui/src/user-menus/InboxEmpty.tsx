"use client"

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

// The bell's window with nothing in it: our tray. Once in 7 s a letter flies in, turns out to be nothing (its outline
// breaks into dashes) and melts away; the tray then stands empty. The base style is the empty tray (reduced motion).
export function InboxEmpty({ message }: { message: string }) {
  return <div className="ib-head-empty">
    <svg viewBox="0 0 120 76" width="108" height="69" aria-hidden="true" focusable="false">
      <path className="ib-head-empty__line" d="M20 52 36 41H84L100 52" />
      <g className="ib-head-empty__letter">
        <rect className="ib-head-empty__paper" x="42" y="22" width="36" height="24" rx="3" />
        <path className="ib-head-empty__line" d="M43 24 56 35.200Q60 37.400 64 35.200L77 24" />
      </g>
      <g className="ib-head-empty__ghost">
        <rect x="42" y="22" width="36" height="24" rx="3" />
        <path d="M43 24 56 35.200Q60 37.400 64 35.200L77 24" />
      </g>
      <path className="ib-head-empty__tray" d="M20 52H42a4 4 0 0 1 4 4 4 4 0 0 0 4 4H70a4 4 0 0 0 4-4 4 4 0 0 1 4-4h22V67a5 5 0 0 1-5 5H25a5 5 0 0 1-5-5Z" />
    </svg>
    <p>{message}</p>
  </div>
}
