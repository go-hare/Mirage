import { cn } from './cn';

export interface ProfileAvatarProps {
  readonly id: string;
  readonly name: string;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
}

const AVATAR_GRADIENTS = [
  'bg-gradient-to-br from-blue-500 to-indigo-600',
  'bg-gradient-to-br from-violet-500 to-purple-600',
  'bg-gradient-to-br from-pink-500 to-rose-600',
  'bg-gradient-to-br from-orange-400 to-amber-600',
  'bg-gradient-to-br from-teal-400 to-emerald-600',
  'bg-gradient-to-br from-cyan-500 to-blue-600',
  'bg-gradient-to-br from-emerald-500 to-green-600',
  'bg-gradient-to-br from-indigo-400 to-violet-600',
] as const;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

const SIZE_CLASSES: Record<NonNullable<ProfileAvatarProps['size']>, string> = {
  sm: 'h-7 w-7 rounded-[8px] text-[12px]',
  md: 'h-9 w-9 rounded-[10px] text-[14px]',
  lg: 'h-14 w-14 rounded-[16px] text-[22px]',
};

export function ProfileAvatar({
  id,
  name,
  size = 'md',
  className,
}: ProfileAvatarProps) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() || '?';
  const gradient = AVATAR_GRADIENTS[hashString(id || name) % AVATAR_GRADIENTS.length];

  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center font-semibold text-white shadow-sm select-none',
        gradient,
        SIZE_CLASSES[size],
        className
      )}
    >
      {initial}
    </div>
  );
}
