export function Peta({ size = 34 }: { size?: number }) {
  return <svg className="peta" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="24" fill="#f1e3d3" />
    <path d="M10 31c0-10 6-18 15-18 8 0 13 6 13 14 0 7-6 12-14 12-9 0-14-3-14-8Z" fill="#fffdf8" stroke="#cbbfa9" strokeWidth="1.2" />
    <path d="M37 24.5 44 27l-7 2.2Z" fill="#e78f8a" stroke="#c9736e" strokeWidth=".8" strokeLinejoin="round" />
    <circle cx="31" cy="23" r="2.9" fill="none" stroke="#e78f8a" strokeWidth="1.1" />
    <circle cx="31" cy="23" r="1.7" fill="#3a3a33" />
    <path d="M16 30c3 3 8 4 12 2" fill="none" stroke="#cbbfa9" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="27.5" cy="28.5" r="2.2" fill="#f6c9c0" opacity=".8" />
  </svg>;
}
