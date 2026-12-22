import React from 'react';

interface ItemIconProps {
  itemId: string;
  size?: number;
  className?: string;
}

/**
 * Crisp geometric SVG Minecraft-inspired icons for every common survival/PvP item.
 * Zero external URL dependencies so inventory grids always render reliably offline.
 */
export const ItemIcon: React.FC<ItemIconProps> = ({ itemId, size = 28, className = '' }) => {
  const id = itemId.replace(/^minecraft:/, '');

  const renderGlyph = () => {
    switch (id) {
      case 'totem_of_undying':
        return (
          <g>
            <rect x="6" y="4" width="12" height="8" rx="1.5" fill="#FBBF24" />
            <rect x="4" y="9" width="4" height="5" rx="1" fill="#F59E0B" />
            <rect x="16" y="9" width="4" height="5" rx="1" fill="#F59E0B" />
            <rect x="8" y="12" width="8" height="8" rx="1" fill="#D97706" />
            <rect x="8" y="7" width="3" height="2.5" fill="#10B981" />
            <rect x="13" y="7" width="3" height="2.5" fill="#10B981" />
            <rect x="10.5" y="9.5" width="3" height="2.5" fill="#FDE68A" />
            <rect x="10" y="14" width="4" height="4" fill="#FDE68A" />
          </g>
        );
      case 'ender_pearl':
        return (
          <g>
            <circle cx="12" cy="12" r="8" fill="#0F766E" stroke="#115E59" strokeWidth="1.5" />
            <circle cx="12" cy="12" r="5.5" fill="#14B8A6" />
            <circle cx="12" cy="12" r="2.8" fill="#042F2E" />
            <rect x="8" y="7.5" width="2.5" height="2.5" rx="0.5" fill="#99F6E4" />
          </g>
        );
      case 'enchanted_golden_apple':
      case 'golden_apple':
        return (
          <g>
            <path d="M12 6C12 4 13.5 2.5 15 2.5" stroke="#78350F" strokeWidth="2" strokeLinecap="round" fill="none" />
            <path d="M12 6C10 3.5 7.5 3.5 6.5 4.5C7.5 6.5 10 6.5 12 6Z" fill="#22C55E" />
            <path
              d="M12 7.5C8 6 4.5 9 5.5 14C6.5 18.5 9.5 20.5 12 19.5C14.5 20.5 17.5 18.5 18.5 14C19.5 9 16 6 12 7.5Z"
              fill={id === 'enchanted_golden_apple' ? '#FDE047' : '#FBBF24'}
              stroke={id === 'enchanted_golden_apple' ? '#D946EF' : '#B45309'}
              strokeWidth="1.3"
            />
            <rect x="8" y="9.5" width="2.2" height="4" rx="1" fill="#FEF9C3" opacity="0.85" />
          </g>
        );
      case 'netherite_sword':
      case 'diamond_sword': {
        const blade = id === 'netherite_sword' ? '#52525B' : '#38BDF8';
        const edge = id === 'netherite_sword' ? '#A1A1AA' : '#BAE6FD';
        return (
          <g>
            <polygon points="19,3 21,5 11,15 9,13" fill={blade} stroke={edge} strokeWidth="0.9" />
            <polygon points="7,11 13,17 11.5,18.5 5.5,12.5" fill="#78350F" />
            <polygon points="8.5,15.5 4.5,19.5 6,21 10,17" fill="#451A03" />
          </g>
        );
      }
      case 'netherite_pickaxe':
      case 'diamond_pickaxe': {
        const head = id === 'netherite_pickaxe' ? '#52525B' : '#38BDF8';
        const rim = id === 'netherite_pickaxe' ? '#A1A1AA' : '#BAE6FD';
        return (
          <g>
            <line x1="6" y1="19" x2="15" y2="10" stroke="#92400E" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M8 6.5C12.5 4 17 5.5 19.5 10L17 12.5C15.5 9.5 12.5 8 9 9Z" fill={head} stroke={rim} strokeWidth="1" />
          </g>
        );
      }
      case 'mace':
        return (
          <g>
            <line x1="5.5" y1="19" x2="13.5" y2="11" stroke="#3B82F6" strokeWidth="2.8" strokeLinecap="round" />
            <rect x="11" y="3.5" width="9" height="9" rx="1.2" transform="rotate(15 15.5 8)" fill="#64748B" stroke="#CBD5E1" strokeWidth="1.2" />
            <circle cx="15.5" cy="8" r="1.8" fill="#93C5FD" />
          </g>
        );
      case 'end_crystal':
        return (
          <g>
            <rect x="5" y="17.5" width="14" height="3.5" rx="0.5" fill="#475569" />
            <polygon points="12,3 18.5,10 12,17 5.5,10" fill="#F0ABFC" stroke="#C026D3" strokeWidth="1.2" />
            <polygon points="12,6 15.5,10 12,14 8.5,10" fill="#E879F9" />
            <rect x="10.5" y="8.5" width="3" height="3" fill="#FFFFFF" opacity="0.8" />
          </g>
        );
      case 'obsidian':
      case 'crying_obsidian':
        return (
          <g>
            <rect x="4" y="4" width="16" height="16" rx="1.5" fill="#1E1B4B" stroke="#4338CA" strokeWidth="1.2" />
            <polygon points="4,4 12,4 8,10 4,9" fill="#312E81" />
            <polygon points="14,12 20,10 20,20 11,20" fill="#0F172A" />
            {id === 'crying_obsidian' && (
              <>
                <rect x="7" y="7" width="2.2" height="6" rx="0.5" fill="#C084FC" />
                <rect x="15" y="9" width="2.2" height="5" rx="0.5" fill="#A855F7" />
              </>
            )}
          </g>
        );
      case 'respawn_anchor':
        return (
          <g>
            <rect x="4" y="4" width="16" height="16" rx="1.5" fill="#1E1B4B" stroke="#6366F1" strokeWidth="1.2" />
            <rect x="7" y="7" width="10" height="4" rx="0.5" fill="#F59E0B" />
            <circle cx="12" cy="14" r="3.2" fill="#A855F7" stroke="#F0ABFC" strokeWidth="1" />
          </g>
        );
      case 'glowstone':
        return (
          <g>
            <rect x="4" y="4" width="16" height="16" rx="1.5" fill="#B45309" stroke="#FDE047" strokeWidth="1.1" />
            <rect x="6" y="6" width="5" height="5" fill="#FDE047" />
            <rect x="13" y="7" width="5" height="4" fill="#FBBF24" />
            <rect x="7" y="13" width="6" height="5" fill="#FBBF24" />
            <rect x="14" y="13" width="4" height="5" fill="#FEF08A" />
          </g>
        );
      case 'cobblestone':
        return (
          <g>
            <rect x="4" y="4" width="16" height="16" rx="1.5" fill="#475569" stroke="#64748B" strokeWidth="1" />
            <rect x="5" y="5" width="6" height="6" rx="0.6" fill="#64748B" />
            <rect x="12" y="5" width="7" height="5" rx="0.6" fill="#94A3B8" />
            <rect x="5" y="12" width="8" height="7" rx="0.6" fill="#94A3B8" />
            <rect x="14" y="11" width="5" height="8" rx="0.6" fill="#64748B" />
          </g>
        );
      case 'elytra':
        return (
          <g>
            <path d="M12 5C8.5 5 5 9 4 17.5C7 17 10 15 12 12C14 15 17 17 20 17.5C19 9 15.5 5 12 5Z" fill="#64748B" stroke="#CBD5E1" strokeWidth="1.2" />
            <path d="M12 6.5V12" stroke="#1E293B" strokeWidth="1.4" />
          </g>
        );
      case 'firework_rocket':
        return (
          <g>
            <polygon points="15,4 19,8 10,17 6,13" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.9" />
            <polygon points="16,3 20,7 18,9 14,5" fill="#EF4444" />
            <line x1="7.5" y1="15.5" x2="4.5" y2="20" stroke="#A16207" strokeWidth="2" strokeLinecap="round" />
          </g>
        );
      case 'water_bucket':
        return (
          <g>
            <path d="M6 9L7.5 19H16.5L18 9Z" fill="#94A3B8" stroke="#CBD5E1" strokeWidth="1" />
            <ellipse cx="12" cy="9" rx="6" ry="2.6" fill="#38BDF8" stroke="#E2E8F0" strokeWidth="1" />
          </g>
        );
      case 'potion':
        return (
          <g>
            <rect x="9.5" y="4" width="5" height="3" rx="0.6" fill="#92400E" />
            <path d="M10 7V9.5L6.5 14C5.5 16.5 7 20 12 20C17 20 18.5 16.5 17.5 14L14 9.5V7Z" fill="#1E293B" stroke="#94A3B8" strokeWidth="1.1" />
            <path d="M7.5 14.5C6.8 16.5 8.1 19 12 19C15.9 19 17.2 16.5 16.5 14.5Z" fill="#F97316" />
          </g>
        );
      case 'wind_charge':
        return (
          <g>
            <circle cx="12" cy="12" r="7" fill="#BAE6FD" stroke="#38BDF8" strokeWidth="1.4" />
            <path d="M8 10.5C9.5 8.5 14.5 8.5 16 10.5M7.5 13.5C9.5 15.5 14.5 15.5 16.5 13.5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" fill="none" />
          </g>
        );
      case 'chorus_fruit':
        return (
          <g>
            <circle cx="12" cy="13" r="6" fill="#7E22CE" stroke="#C084FC" strokeWidth="1.2" />
            <path d="M12 7V4.5M12 5.5L15 4" stroke="#581C87" strokeWidth="2" strokeLinecap="round" />
            <circle cx="10" cy="11.5" r="1.3" fill="#E9D5FF" />
          </g>
        );
      case 'golden_carrot':
        return (
          <g>
            <polygon points="16,8 19,11 7,20 4,17" fill="#FBBF24" stroke="#D97706" strokeWidth="1" />
            <path d="M16 8L19 4M17 9L21 7" stroke="#22C55E" strokeWidth="2" strokeLinecap="round" />
          </g>
        );
      case 'cooked_beef':
        return (
          <g>
            <path d="M6 12C6 8 9.5 6 14 6.5C18 7 19.5 10.5 18.5 14.5C17.5 18 12.5 19.5 8.5 17.5C6.5 16.5 6 14 6 12Z" fill="#7C2D12" stroke="#B45309" strokeWidth="1.2" />
            <path d="M9 11C11 9.5 14 10 15.5 12" stroke="#FCA5A5" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          </g>
        );
      case 'shield':
        return (
          <g>
            <path d="M6 4H18V12.5C18 16.5 15 19 12 20.5C9 19 6 16.5 6 12.5V4Z" fill="#78350F" stroke="#CBD5E1" strokeWidth="1.8" />
            <rect x="8" y="6" width="8" height="10" rx="0.6" fill="#92400E" />
          </g>
        );
      case 'bow':
        return (
          <g>
            <path d="M7 18C13 17 17 13 18 7" stroke="#92400E" strokeWidth="2.4" fill="none" strokeLinecap="round" />
            <line x1="7" y1="18" x2="18" y2="7" stroke="#E2E8F0" strokeWidth="1" />
          </g>
        );
      case 'netherite_helmet':
        return (
          <g>
            <path d="M5 13C5 8 8 5 12 5C16 5 19 8 19 13V17H15V13H9V17H5V13Z" fill="#3F3F46" stroke="#71717A" strokeWidth="1.2" />
          </g>
        );
      case 'netherite_chestplate':
        return (
          <g>
            <path d="M5 6H9L12 9L15 6H19L20 11L17 12V19H7V12L4 11L5 6Z" fill="#3F3F46" stroke="#71717A" strokeWidth="1.2" />
          </g>
        );
      case 'netherite_leggings':
        return (
          <g>
            <path d="M6 5H18V19H13.5V12H10.5V19H6V5Z" fill="#3F3F46" stroke="#71717A" strokeWidth="1.2" />
          </g>
        );
      case 'netherite_boots':
        return (
          <g>
            <path d="M4.5 11H9.5V15H11V19H4.5V11ZM14.5 11H19.5V19H13V15H14.5V11Z" fill="#3F3F46" stroke="#71717A" strokeWidth="1.2" />
          </g>
        );
      default: {
        const initials = id
          .split('_')
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('');
        return (
          <g>
            <rect x="4" y="4" width="16" height="16" rx="2" fill="#232B38" stroke="#475569" strokeWidth="1" />
            <text x="12" y="15" textAnchor="middle" fill="#CBD5E1" fontSize="8" fontFamily="monospace" fontWeight="600">
              {initials || '?'}
            </text>
          </g>
        );
      }
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
    >
      {renderGlyph()}
    </svg>
  );
};
