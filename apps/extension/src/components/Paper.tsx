// Ilustração da área de abertura. A animação é apenas decorativa.
export function Paper() {
  return <svg viewBox="0 0 196 112" className="paperArt" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="sheet" x1="0" y1="0" x2=".9" y2="1">
        <stop stopColor="#fff"/><stop offset="1" stopColor="#e7edf7"/>
      </linearGradient>
      <linearGradient id="metal" x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#a5681d"/><stop offset=".25" stopColor="#ffdf8c"/><stop offset=".5" stopColor="#fff1bd"/>
        <stop offset=".74" stopColor="#e6ac48"/><stop offset="1" stopColor="#986022"/>
      </linearGradient>
      <linearGradient id="pen" x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#071423"/><stop offset=".24" stopColor="#415678"/><stop offset=".4" stopColor="#223855"/>
        <stop offset=".85" stopColor="#08172b"/><stop offset="1" stopColor="#243e63"/>
      </linearGradient>
      <path id="spark" d="M0-7Q.6-.7 6 0Q.6.7 0 7Q-.6.7-6 0Q-.6-.7 0-7" fill="#e9b95e"/>
    </defs>
    <g stroke="currentColor" strokeWidth=".8" opacity=".45" strokeLinecap="round">
      <path d="M49 81C-30 60 109 16 159 38S99 98 33 81" strokeDasharray="4 5"/>
      <path d="M35 43C80 12 193 34 159 68" opacity=".6"/>
    </g>
    <use href="#spark" x="42" y="35"/><use href="#spark" x="150" y="83" />
    <use href="#spark" transform="translate(119 11) scale(.61)"/>
    <g className="sheets">
      <rect x="65" y="23" width="61" height="77" rx="7" fill="#aa7734" transform="rotate(-13 95 61)"/>
      <rect x="65" y="21" width="61" height="77" rx="7" fill="url(#metal)" transform="rotate(-13 95 61)"/>
      <g transform="rotate(4 96 56)">
        <path d="M69 93V23Q69 16 76 16H112L130 34V93Q130 100 123 100H76Q69 100 69 93" fill="#bcc8da"/>
        <path d="M69 91V21Q69 14 76 14H112L130 32V91Q130 98 123 98H76Q69 98 69 91" fill="url(#sheet)" stroke="#c5cedb"/>
        <path d="M112 14V27Q112 32 117 32H130" fill="#c6d0df"/>
        <path d="M80 41H117M80 48H117M80 55H104M80 85H116" stroke="#b6c3d6" strokeWidth="2.4" strokeLinecap="round"/>
        <path d="M80 77C88 75 97 61 91 62C86 63 80 85 92 77L99 71Q96 81 103 76Q107 72 111 75" stroke="#183455" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </g>
    </g>
    <g className="nib">
      <g transform="translate(109 76) rotate(-48)">
        <path d="M0 0L14-6 20-4V4L14 6Z" fill="url(#metal)" stroke="#9f712d" strokeWidth=".6"/>
        <path d="M1 0H11" stroke="#613f1b" strokeWidth=".7"/>
        <circle cx="11" r="1.35" fill="#4d3721"/>
        <rect x="17" y="-5.5" width="54" height="11" rx="4" fill="url(#pen)"/>
        <path d="M18-5H21V5H18ZM38-5.5H41V5.5H38ZM66-5H69V5H66Z" fill="url(#metal)"/>
        <path d="M44-4H64" stroke="#f5cd76" strokeWidth="1.8" strokeLinecap="round"/>
      </g>
    </g>
  </svg>
}
