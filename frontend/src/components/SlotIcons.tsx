"use client";

export type BarSymbolId =
  | "WHISKY"
  | "BEER"
  | "AREQE"
  | "TEJE"
  | "DRAFT"
  | "TELA"
  | "CIGARETTE"
  | "WEED";

export function SlotSymbolArtwork({
  symbol,
  className = "w-full h-full",
}: {
  symbol: BarSymbolId;
  className?: string;
}) {
  switch (symbol) {
    case "WHISKY":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="whiskyGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="whiskyBottle" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDE68A" />
              <stop offset="35%" stopColor="#D97706" />
              <stop offset="80%" stopColor="#78350F" />
              <stop offset="100%" stopColor="#451A03" />
            </linearGradient>
            <linearGradient id="goldCap" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#D97706" />
              <stop offset="100%" stopColor="#92400E" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#whiskyGlow)" />
          {/* Crystal Decanter */}
          <rect x="38" y="13" width="20" height="12" rx="3" fill="url(#goldCap)" stroke="#FEF08A" strokeWidth="1.5" />
          <rect x="42" y="25" width="12" height="15" fill="url(#whiskyBottle)" />
          <path d="M27 48 C27 40 35 38 42 38 L54 38 C61 38 69 40 69 48 L72 96 C72 102 67 106 61 106 L35 106 C29 106 24 102 24 96 Z" fill="url(#whiskyBottle)" stroke="#FBBF24" strokeWidth="2" />
          {/* Label */}
          <rect x="31" y="57" width="34" height="24" rx="3" fill="#1C100B" stroke="#F5B82E" strokeWidth="1.5" />
          <path d="M48 61 L51 67 L57 67 L52 71 L54 77 L48 73 L42 77 L44 71 L39 67 L45 67 Z" fill="#FBBF24" />
          {/* Glass Shine */}
          <path d="M31 46 L31 94" stroke="white" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
          {/* Rocks Glass with Ice */}
          <path d="M68 74 L98 74 L94 104 C93 107 90 108 87 108 L79 108 C76 108 73 107 72 104 Z" fill="#FFFBEB" fillOpacity="0.22" stroke="#FDE68A" strokeWidth="2" />
          <path d="M71 84 L95 84 L93 103 C92 105 90 106 87 106 L79 106 C76 106 74 105 73 103 Z" fill="#D97706" fillOpacity="0.88" />
          <rect x="75" y="81" width="9" height="9" rx="2" transform="rotate(14 79 85)" fill="#E0F2FE" fillOpacity="0.85" />
          <rect x="83" y="86" width="8" height="8" rx="2" transform="rotate(-12 87 90)" fill="#BAE6FD" fillOpacity="0.8" />
        </svg>
      );

    case "BEER":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="beerGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="beerBottle" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#34D399" />
              <stop offset="50%" stopColor="#059669" />
              <stop offset="100%" stopColor="#064E3B" />
            </linearGradient>
            <linearGradient id="beerLiquid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#beerGlow)" />
          {/* Green Frosted Bottle */}
          <rect x="35" y="11" width="12" height="7" rx="2" fill="#FBBF24" />
          <path d="M36 18 L46 18 L48 39 C54 44 56 50 56 58 L56 102 C56 106 53 108 49 108 L33 108 C29 108 26 106 26 102 L26 58 C26 50 28 44 34 39 Z" fill="url(#beerBottle)" stroke="#6EE7B7" strokeWidth="1.8" />
          <rect x="30" y="61" width="22" height="22" rx="3" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5" />
          <circle cx="41" cy="72" r="6" fill="#059669" />
          <path d="M31 54 L31 98" stroke="white" strokeOpacity="0.4" strokeWidth="2.5" strokeLinecap="round" />
          {/* Tall Pilsner Glass */}
          <path d="M64 42 L98 42 L91 106 C90 108 87 109 84 109 L78 109 C75 109 72 108 71 106 Z" fill="url(#beerLiquid)" stroke="#FEF08A" strokeWidth="2" />
          {/* Creamy Foam */}
          <path d="M62 42 C60 34 68 30 74 33 C78 27 87 28 90 34 C96 32 101 37 99 44 C94 48 88 47 84 52 C81 55 77 49 74 47 C68 48 63 46 62 42 Z" fill="#FFFFFF" />
          <circle cx="77" cy="68" r="2" fill="white" fillOpacity="0.7" />
          <circle cx="85" cy="82" r="2.5" fill="white" fillOpacity="0.7" />
          <circle cx="79" cy="92" r="1.5" fill="white" fillOpacity="0.7" />
        </svg>
      );

    case "AREQE":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="areqeGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FB923C" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#FB923C" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="areqeGlass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF3C7" />
              <stop offset="45%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#92400E" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#areqeGlow)" />
          {/* Traditional Woven Neck & Wax Seal */}
          <rect x="51" y="10" width="18" height="10" rx="2" fill="#DC2626" stroke="#FCD34D" strokeWidth="1.5" />
          <path d="M49 20 L71 20 L74 38 L46 38 Z" fill="#D97706" stroke="#FDE68A" strokeWidth="1.5" />
          <path d="M48 25 L72 25 M47 31 L73 31" stroke="#059669" strokeWidth="2.5" />
          {/* Ornate Bulbed Ethiopian Areqe Bottle */}
          <path d="M46 38 C32 45 28 60 32 76 L35 102 C36 107 40 110 46 110 L74 110 C80 110 84 107 85 102 L88 76 C92 60 88 45 74 38 Z" fill="url(#areqeGlass)" stroke="#FDE68A" strokeWidth="2.2" />
          {/* Gold Medallion Emblem */}
          <ellipse cx="60" cy="73" rx="20" ry="17" fill="#1E110B" stroke="#F5B82E" strokeWidth="2.5" />
          <path d="M44 69 L76 69" stroke="#10B981" strokeWidth="2.5" />
          <path d="M44 73 L76 73" stroke="#FBBF24" strokeWidth="2.5" />
          <path d="M44 77 L76 77" stroke="#EF4444" strokeWidth="2.5" />
          <circle cx="60" cy="73" r="6" fill="#F5B82E" />
          <path d="M38 52 C35 62 36 74 39 94" stroke="white" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case "TEJE":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="tejeGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="bereleBulb" cx="40%" cy="38%" r="60%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#tejeGlow)" />
          {/* Berele Narrow Neck */}
          <ellipse cx="60" cy="17" rx="13" ry="4" fill="#FEF3C7" fillOpacity="0.4" stroke="#FDE68A" strokeWidth="2" />
          <path d="M51 18 L51 54 L69 54 L69 18" fill="#FEF3C7" fillOpacity="0.25" stroke="#FDE68A" strokeWidth="2" />
          {/* Decorative Ethiopian Band */}
          <rect x="49" y="42" width="22" height="8" rx="2" fill="#991B1B" stroke="#F5B82E" strokeWidth="1.5" />
          {/* Round Honey-Wine Berele Bulb */}
          <circle cx="60" cy="81" r="29" fill="url(#bereleBulb)" stroke="#FDE68A" strokeWidth="2.5" />
          <path d="M41 72 C39 81 42 93 51 100" stroke="white" strokeOpacity="0.5" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="72" cy="74" r="4" fill="white" fillOpacity="0.35" />
        </svg>
      );

    case "DRAFT":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="draftGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="mugLiquid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#draftGlow)" />
          {/* Mug Handle */}
          <path d="M80 50 L93 50 C99 50 102 54 102 60 L102 86 C102 92 99 96 93 96 L80 96" fill="none" stroke="#E2E8F0" strokeWidth="7" strokeLinecap="round" />
          <path d="M80 50 L93 50 C99 50 102 54 102 60 L102 86 C102 92 99 96 93 96 L80 96" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          {/* Mug Body */}
          <rect x="26" y="40" width="56" height="68" rx="7" fill="url(#mugLiquid)" stroke="#E2E8F0" strokeWidth="3" />
          {/* Vertical Glass Ridges */}
          <rect x="34" y="54" width="7" height="44" rx="3" fill="white" fillOpacity="0.24" />
          <rect x="50" y="54" width="7" height="44" rx="3" fill="white" fillOpacity="0.24" />
          <rect x="66" y="54" width="7" height="44" rx="3" fill="white" fillOpacity="0.24" />
          {/* Overflowing Foam Crown */}
          <path d="M23 41 C20 30 30 23 39 27 C44 17 58 17 64 26 C72 21 85 26 84 39 C85 45 78 48 73 46 L70 59 C68 63 63 60 63 54 L63 45 L46 46 L42 63 C41 67 36 66 36 60 L36 46 C29 47 24 45 23 41 Z" fill="#FFFFFF" />
        </svg>
      );

    case "TELA":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="telaGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="clayPot" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="50%" stopColor="#B45309" />
              <stop offset="100%" stopColor="#7C2D12" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="52" fill="url(#telaGlow)" />
          {/* Rim */}
          <ellipse cx="60" cy="28" rx="22" ry="7" fill="#78350F" stroke="#FCD34D" strokeWidth="2.5" />
          <ellipse cx="60" cy="28" rx="16" ry="4" fill="#FDE047" fillOpacity="0.6" />
          {/* Traditional Painted Clay/Calabash Jug */}
          <path d="M40 31 C40 38 43 41 37 48 C22 61 23 88 38 103 C45 109 75 109 82 103 C97 88 98 61 83 48 C77 41 80 38 80 31 Z" fill="url(#clayPot)" stroke="#FDE68A" strokeWidth="2" />
          {/* Geometric Ethiopian Pattern Band */}
          <path d="M29 70 L91 70 L89 83 L31 83 Z" fill="#1E1B4B" />
          <path d="M32 76 L41 71 L50 81 L59 71 L68 81 L77 71 L87 81" fill="none" stroke="#F5B82E" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M30 66 L90 66" stroke="#10B981" strokeWidth="2.5" />
          <path d="M32 86 L88 86" stroke="#EF4444" strokeWidth="2.5" />
          <path d="M38 54 C33 65 34 78 40 94" stroke="white" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case "CIGARETTE":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="wildGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F5B82E" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#F5B82E" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="packBody" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#DC2626" />
              <stop offset="60%" stopColor="#991B1B" />
              <stop offset="100%" stopColor="#450A0A" />
            </linearGradient>
            <linearGradient id="wildGold" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F5B82E" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="54" fill="url(#wildGlow)" />
          {/* Smoke Wisps */}
          <path d="M84 18 C80 12 90 10 86 4" fill="none" stroke="#E2E8F0" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" />
          <path d="M92 22 C89 15 99 13 94 6" fill="none" stroke="#CBD5E1" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
          {/* Lit Cigarette */}
          <g transform="rotate(-24 72 34)">
            <rect x="46" y="29" width="16" height="10" rx="1.5" fill="#D97706" stroke="#FDE68A" strokeWidth="1" />
            <rect x="62" y="29" width="28" height="10" rx="1" fill="#F8FAFC" />
            <rect x="90" y="29" width="5" height="10" rx="1.5" fill="#EF4444" />
            <circle cx="94" cy="34" r="3" fill="#FBBF24" />
          </g>
          {/* Red & Gold Pack */}
          <rect x="28" y="38" width="52" height="58" rx="6" fill="url(#packBody)" stroke="#FBBF24" strokeWidth="2.5" />
          <path d="M28 54 L80 54" stroke="#FBBF24" strokeWidth="2" />
          <polygon points="54,60 58,68 67,68 60,73 63,81 54,76 45,81 48,73 41,68 50,68" fill="#FDE047" />
          {/* Ornate WILD Ribbon */}
          <rect x="16" y="83" width="88" height="24" rx="5" fill="url(#wildGold)" stroke="#78350F" strokeWidth="2.5" />
          <text
            x="60"
            y="100"
            textAnchor="middle"
            fill="#1C100B"
            fontWeight="900"
            fontSize="16"
            fontFamily="system-ui, sans-serif"
            letterSpacing="2"
          >
            WILD
          </text>
        </svg>
      );

    case "WEED":
      return (
        <svg viewBox="0 0 120 120" className={className}>
          <defs>
            <radialGradient id="weedGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#22C55E" stopOpacity="0.75" />
              <stop offset="65%" stopColor="#A855F7" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#A855F7" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="leafGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#86EFAC" />
              <stop offset="45%" stopColor="#16A34A" />
              <stop offset="100%" stopColor="#14532D" />
            </linearGradient>
            <linearGradient id="bonusRibbon" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#C084FC" />
              <stop offset="50%" stopColor="#9333EA" />
              <stop offset="100%" stopColor="#6B21A8" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="56" r="54" fill="url(#weedGlow)" />
          {/* 7-Blade 3D Botanical Leaf */}
          <g stroke="#FDE047" strokeWidth="1.6" strokeLinejoin="round">
            {/* Center tall blade */}
            <path d="M60 12 C67 30 68 54 60 72 C52 54 53 30 60 12 Z" fill="url(#leafGrad)" />
            {/* Left & Right upper blades */}
            <path d="M29 28 C44 37 54 52 58 72 C44 61 34 45 29 28 Z" fill="url(#leafGrad)" />
            <path d="M91 28 C76 37 66 52 62 72 C76 61 86 45 91 28 Z" fill="url(#leafGrad)" />
            {/* Left & Right side blades */}
            <path d="M16 57 C33 56 47 62 57 74 C40 73 26 68 16 57 Z" fill="url(#leafGrad)" />
            <path d="M104 57 C87 56 73 62 63 74 C80 73 94 68 104 57 Z" fill="url(#leafGrad)" />
            {/* Lower small blades */}
            <path d="M32 82 C42 76 51 75 58 76 C50 82 40 84 32 82 Z" fill="url(#leafGrad)" />
            <path d="M88 82 C78 76 69 75 62 76 C70 82 80 84 88 82 Z" fill="url(#leafGrad)" />
          </g>
          {/* Stem */}
          <path d="M60 72 L60 88" stroke="#4ADE80" strokeWidth="3.5" strokeLinecap="round" />
          {/* BONUS / SCATTER Ribbon */}
          <rect x="14" y="85" width="92" height="24" rx="5" fill="url(#bonusRibbon)" stroke="#FDE047" strokeWidth="2.2" />
          <text
            x="60"
            y="102"
            textAnchor="middle"
            fill="#FEF08A"
            fontWeight="900"
            fontSize="14"
            fontFamily="system-ui, sans-serif"
            letterSpacing="1.6"
          >
            BONUS
          </text>
        </svg>
      );
  }
}
