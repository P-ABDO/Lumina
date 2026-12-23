import { useTranslation } from 'react-i18next';
import { LegalPageLayout, type LegalSection } from '../../components/layout/LegalPageLayout';

export default function PrivacyPage() {
  const { t } = useTranslation();
  const sections = t('legal.privacy_sections', { returnObjects: true }) as LegalSection[];

  return (
    <LegalPageLayout
      title={t('legal.privacy_title')}
      updated={t('legal.last_updated')}
      intro={t('legal.privacy_intro')}
      sections={Array.isArray(sections) ? sections : []}
      alternateLink={{ to: '/terms', label: t('legal.terms_title') }}
    />
  );
}
