import { useTranslation } from 'react-i18next';
import { LegalPageLayout, type LegalSection } from '../../components/layout/LegalPageLayout';

export default function TermsPage() {
  const { t } = useTranslation();
  const sections = t('legal.terms_sections', { returnObjects: true }) as LegalSection[];

  return (
    <LegalPageLayout
      title={t('legal.terms_title')}
      updated={t('legal.last_updated')}
      intro={t('legal.terms_intro')}
      sections={Array.isArray(sections) ? sections : []}
      alternateLink={{ to: '/privacy', label: t('legal.privacy_title') }}
    />
  );
}
