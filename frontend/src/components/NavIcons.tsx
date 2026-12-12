"use client";

export function WingedGoldCrest({ className = "w-10 h-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 54" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="wingGold" x1="0" y1="0" x2="80" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF2A6" />
          <stop offset="45%" stopColor="#F5B82E" />
          <stop offset="100%" stopColor="#9A5B08" />
        </linearGradient>
      </defs>
      {/* Left Golden Wing */}
      <path d="M4 10 C18 10 30 16 38 24 L26 26 C18 22 10 20 5 18 Z" fill="url(#wingGold)" stroke="#5C3203" strokeWidth="1" />
      <path d="M6 21 C18 22 28 26 36 31 L24 34 C16 31 10 29 7 27 Z" fill="url(#wingGold)" stroke="#5C3203" strokeWidth="1" />
      <path d="M10 32 C19 33 27 36 34 40 L24 43 C17 40 13 38 11 36 Z" fill="url(#wingGold)" stroke="#5C3203" strokeWidth="1" />
      {/* Lapis & Ruby Crest Shield */}
      <path d="M31 12 L49 12 L45 38 L40 44 L35 38 Z" fill="#1E3A8A" stroke="url(#wingGold)" strokeWidth="2.5" />
      <path d="M34 15 L46 15 L44 23 L36 23 Z" fill="#DC2626" />
      {/* Eye of Fortune */}
      <path d="M51 24 C57 18 66 18 72 24 C66 30 57 30 51 24 Z" stroke="url(#wingGold)" strokeWidth="2.4" fill="#181209" />
      <circle cx="61.5" cy="24" r="3.4" fill="url(#wingGold)" />
      <path d="M55 29 C57 35 61 38 66 39" stroke="url(#wingGold)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function BingoBallNavIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="bingoBallGrad" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#7F1D1D" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="17" fill="url(#bingoBallGrad)" stroke="#FCD34D" strokeWidth="1.6" />
      <circle cx="20" cy="20" r="9.5" fill="#FFFFFF" stroke="#B91C1C" strokeWidth="1.2" />
      <text x="20" y="24.5" textAnchor="middle" fontSize="13" fontWeight="900" fill="#111827" fontFamily="sans-serif">B</text>
      <ellipse cx="14" cy="11" rx="4" ry="2" transform="rotate(-25 14 11)" fill="#FFFFFF" opacity="0.65" />
    </svg>
  );
}

export function Slot777NavIcon({ className = "w-7 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 46 36" className={className} fill="none" aria-hidden="true">
      <rect x="2" y="5" width="38" height="27" rx="5" fill="#B91C1C" stroke="#F5B82E" strokeWidth="2" />
      <rect x="6" y="10" width="9" height="17" rx="1.5" fill="#FFFBEB" />
      <rect x="16.5" y="10" width="9" height="17" rx="1.5" fill="#FFFBEB" />
      <rect x="27" y="10" width="9" height="17" rx="1.5" fill="#FFFBEB" />
      <text x="10.5" y="23" textAnchor="middle" fontSize="12" fontWeight="900" fill="#DC2626">7</text>
      <text x="21" y="23" textAnchor="middle" fontSize="12" fontWeight="900" fill="#DC2626">7</text>
      <text x="31.5" y="23" textAnchor="middle" fontSize="12" fontWeight="900" fill="#DC2626">7</text>
      {/* Lever */}
      <path d="M40 20 H43 V11" stroke="#D1D5DB" strokeWidth="2" strokeLinecap="round" />
      <circle cx="43" cy="9" r="3" fill="#EF4444" stroke="#FCD34D" strokeWidth="1" />
    </svg>
  );
}

export function GoldSpadeNavIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="spadeGold" x1="6" y1="4" x2="30" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#F5B82E" />
          <stop offset="100%" stopColor="#9A5B08" />
        </linearGradient>
      </defs>
      <path
        d="M18 4 C18 4 6 14 6 21 C6 25.5 9.8 28 13.5 28 C15.4 28 16.8 27 17.4 25.8 L15 32 H21 L18.6 25.8 C19.2 27 20.6 28 22.5 28 C26.2 28 30 25.5 30 21 C30 14 18 4 18 4 Z"
        fill="url(#spadeGold)"
        stroke="#78350F"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function CloverNavIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="cloverG" x1="6" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#86EFAC" />
          <stop offset="55%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#14532D" />
        </linearGradient>
      </defs>
      <circle cx="13" cy="12" r="6" fill="url(#cloverG)" />
      <circle cx="23" cy="12" r="6" fill="url(#cloverG)" />
      <circle cx="13" cy="22" r="6" fill="url(#cloverG)" />
      <circle cx="23" cy="22" r="6" fill="url(#cloverG)" />
      <path d="M18 22 Q18 30 22 33" stroke="#16A34A" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function GiftPromoNavIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <rect x="6" y="15" width="24" height="17" rx="2" fill="#DC2626" stroke="#FDE047" strokeWidth="1.2" />
      <rect x="4" y="10" width="28" height="6" rx="1.5" fill="#EF4444" stroke="#FDE047" strokeWidth="1.2" />
      <rect x="16" y="10" width="4" height="22" fill="#FACC15" />
      <path d="M18 10 C13 4 9 6 11 10 Z" fill="#FACC15" />
      <path d="M18 10 C23 4 27 6 25 10 Z" fill="#FACC15" />
    </svg>
  );
}

export function CoinsDepositNavIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <ellipse cx="14" cy="27" rx="8" ry="3.2" fill="#CA8A04" stroke="#FEF08A" strokeWidth="1" />
      <ellipse cx="14" cy="23" rx="8" ry="3.2" fill="#EAB308" stroke="#FEF08A" strokeWidth="1" />
      <ellipse cx="14" cy="19" rx="8" ry="3.2" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
      <ellipse cx="14" cy="15" rx="8" ry="3.2" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1" />
      <ellipse cx="23" cy="28" rx="7" ry="2.8" fill="#CA8A04" stroke="#FEF08A" strokeWidth="1" />
      <ellipse cx="23" cy="24.5" rx="7" ry="2.8" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
      <ellipse cx="23" cy="21" rx="7" ry="2.8" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1" />
    </svg>
  );
}

export function FlagUS({ className = "w-4 h-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 16" className={className} aria-hidden="true">
      <rect width="24" height="16" rx="2" fill="#FFFFFF" />
      <rect y="0" width="24" height="2.3" fill="#DC2626" />
      <rect y="4.5" width="24" height="2.3" fill="#DC2626" />
      <rect y="9" width="24" height="2.3" fill="#DC2626" />
      <rect y="13.5" width="24" height="2.5" fill="#DC2626" />
      <rect width="10.5" height="8.8" fill="#1D4ED8" />
      <circle cx="3" cy="2.5" r="0.8" fill="#FFF" />
      <circle cx="7.2" cy="2.5" r="0.8" fill="#FFF" />
      <circle cx="5.1" cy="4.4" r="0.8" fill="#FFF" />
      <circle cx="3" cy="6.4" r="0.8" fill="#FFF" />
      <circle cx="7.2" cy="6.4" r="0.8" fill="#FFF" />
    </svg>
  );
}

export function FlagET({ className = "w-4 h-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 16" className={className} aria-hidden="true">
      <rect width="24" height="5.3" fill="#16A34A" />
      <rect y="5.3" width="24" height="5.4" fill="#FACC15" />
      <rect y="10.7" width="24" height="5.3" fill="#DC2626" />
      <circle cx="12" cy="8" r="3.4" fill="#1D4ED8" />
      <polygon points="12,5.3 12.7,7.2 14.7,7.2 13.1,8.3 13.7,10.2 12,9.1 10.3,10.2 10.9,8.3 9.3,7.2 11.3,7.2" fill="#FACC15" />
    </svg>
  );
}

export function WalletPlusDepositIcon({ className = "w-6 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 28" className={className} fill="none" aria-hidden="true">
      {/* Wallet Body */}
      <rect x="2" y="5" width="24" height="19" rx="3.5" fill="#FFFBEB" stroke="#065F46" strokeWidth="1.8" />
      <path d="M2 10 H26" stroke="#D97706" strokeWidth="1.6" />
      {/* Clasp */}
      <rect x="17" y="13" width="9" height="6" rx="2" fill="#FACC15" stroke="#065F46" strokeWidth="1.4" />
      <circle cx="20.5" cy="16" r="1.2" fill="#065F46" />
      {/* Crisp + Symbol Badge */}
      <circle cx="28" cy="8" r="6.5" fill="#FACC15" stroke="#064E3B" strokeWidth="1.6" />
      <path d="M28 5 V11 M25 8 H31" stroke="#064E3B" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export function TelebirrIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#00AEEF" />
      <path d="M6 12 C9 8 15 8 18 12" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M8.5 15 C10.5 12.5 13.5 12.5 15.5 15" stroke="#FDE047" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="17.5" r="1.4" fill="#FFFFFF" />
    </svg>
  );
}

export function CBEIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#5B1F69" />
      <circle cx="12" cy="12" r="7" stroke="#F5B82E" strokeWidth="2" />
      <path d="M12 6.5 L15.5 12 L12 17.5 L8.5 12 Z" fill="#F5B82E" />
    </svg>
  );
}

export function CBEBirrIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#15803D" />
      <rect x="3" y="3" width="18" height="18" rx="3.5" stroke="#FACC15" strokeWidth="1.5" />
      <text x="12" y="15.5" textAnchor="middle" fontSize="9.5" fontWeight="900" fill="#FFFFFF" fontFamily="sans-serif">
        Br
      </text>
    </svg>
  );
}

export function AwashIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#1E3A8A" />
      <path d="M5 17 L12 5 L19 17 H15.2 L12 11.2 L8.8 17 Z" fill="#F97316" />
      <path d="M9 17 L12 13 L15 17 Z" fill="#FACC15" />
    </svg>
  );
}

export function AbyssiniaIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#18181B" />
      <circle cx="12" cy="12" r="7.5" fill="#F5B82E" />
      <path d="M9 15 L12 7 L15 15 M10 13 H14" stroke="#18181B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HiLoNavIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <rect x="4" y="6" width="16" height="22" rx="3" fill="#FFFBEB" stroke="#F5B82E" strokeWidth="1.8" />
      <rect x="15" y="9" width="16" height="22" rx="3" fill="#1E293B" stroke="#F5B82E" strokeWidth="1.8" />
      <polygon points="23,14 27.5,20 18.5,20" fill="#22C55E" />
      <polygon points="23,27 27.5,21 18.5,21" fill="#EF4444" />
      <text x="11" y="18" textAnchor="middle" fontSize="9" fontWeight="900" fill="#DC2626">A</text>
    </svg>
  );
}

export function Lucky50NavIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="l50Ball" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="60%" stopColor="#F5B82E" />
          <stop offset="100%" stopColor="#92400E" />
        </radialGradient>
      </defs>
      <circle cx="18" cy="18" r="15" fill="url(#l50Ball)" stroke="#FFFBEB" strokeWidth="1.5" />
      <circle cx="18" cy="18" r="9.5" fill="#18181B" />
      <text x="18" y="21.5" textAnchor="middle" fontSize="10.5" fontWeight="900" fill="#FDE047" fontFamily="sans-serif">
        50
      </text>
    </svg>
  );
}

export function CrashJetNavIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <path d="M5 29 Q16 24 28 7" stroke="#F5B82E" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="3 2" />
      <path d="M29 6 L19 11 L23 15 L25 20 Z" fill="#EF4444" stroke="#FEF08A" strokeWidth="1.2" />
      <circle cx="24" cy="13" r="1.5" fill="#FEF08A" />
    </svg>
  );
}

export function MinesBombNavIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <circle cx="16" cy="21" r="10" fill="#1E293B" stroke="#F5B82E" strokeWidth="1.8" />
      <path d="M23 13 L27 8" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="29" cy="7" r="2.6" fill="#EF4444" />
      <polygon points="16,15 20,21 16,27 12,21" fill="#10B981" stroke="#A7F3D0" strokeWidth="1" />
    </svg>
  );
}

export function KenoGridNavIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <rect x="5" y="5" width="26" height="26" rx="4" fill="#1E293B" stroke="#F5B82E" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="2.6" fill="#F5B82E" />
      <circle cx="18" cy="12" r="2.6" fill="#334155" />
      <circle cx="24" cy="12" r="2.6" fill="#10B981" />
      <circle cx="12" cy="18" r="2.6" fill="#334155" />
      <circle cx="18" cy="18" r="2.6" fill="#F5B82E" />
      <circle cx="24" cy="18" r="2.6" fill="#334155" />
      <circle cx="12" cy="24" r="2.6" fill="#10B981" />
      <circle cx="18" cy="24" r="2.6" fill="#334155" />
      <circle cx="24" cy="24" r="2.6" fill="#F5B82E" />
    </svg>
  );
}
