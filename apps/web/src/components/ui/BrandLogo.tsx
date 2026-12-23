import { useTranslation } from 'react-i18next';

type BrandLogoProps = {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
};

const WORDMARK_HEIGHT: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-7',
  md: 'h-8',
  lg: 'h-10',
};

const MARK_SIZE: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-8 w-8',
};

const AR_TEXT_SIZE: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'text-lg',
  md: 'text-2xl',
  lg: 'text-3xl',
};

/**
 * Renders the theme-aware Lumina wordmark in English and the icon mark + "رُؤى" in Arabic.
 */
export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  const { i18n } = useTranslation();
  const isAr = i18n.language.startsWith('ar');

  if (isAr) {
    return (
      <span
        className={`inline-flex items-center gap-2 font-display font-bold ${AR_TEXT_SIZE[size]} ${className}`}
        style={{ color: 'var(--color-ink)' }}
      >
        <img
          src="/favicon.png"
          alt="رُؤى"
          className={`${MARK_SIZE[size]} object-contain`}
        />
        <span>رُؤى</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center ${className}`}>
      <img
        src="/logo-light.png"
        alt="Lumina"
        className={`${WORDMARK_HEIGHT[size]} w-auto object-contain block dark:hidden`}
      />
      <img
        src="/logo-dark.png"
        alt="Lumina"
        className={`${WORDMARK_HEIGHT[size]} w-auto object-contain hidden dark:block`}
      />
    </span>
  );
}
