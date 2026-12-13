export function LnctLogo({ className = 'w-9 h-9' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="LNCT Bus Tracker">
      <rect width="48" height="48" rx="12" fill="#0F2A56" />
      <rect x="3" y="3" width="42" height="42" rx="10" stroke="#D97706" strokeWidth="1.5" strokeOpacity="0.5" />
      <path d="M12 15C12 12.7909 13.7909 11 16 11H32C34.2091 11 36 12.7909 36 15V29C36 30.6569 34.6569 32 33 32H15C13.3431 32 12 30.6569 12 29V15Z" fill="#FFFFFF" />
      <rect x="15" y="15" width="18" height="9" rx="2" fill="#0F2A56" />
      <circle cx="17.5" cy="28" r="2" fill="#B91C1C" />
      <circle cx="30.5" cy="28" r="2" fill="#B91C1C" />
      <rect x="15" y="32" width="4" height="4" rx="1" fill="#D97706" />
      <rect x="29" y="32" width="4" height="4" rx="1" fill="#D97706" />
      <circle cx="37" cy="11" r="5" fill="#B91C1C" />
      <circle cx="37" cy="11" r="2" fill="#FFFFFF" />
    </svg>
  );
}
