import { useStaffLocale } from './i18n/locale';

export function Ask({
  action,
  onYes,
  onNo,
}: {
  action: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const { t } = useStaffLocale();
  const question = t('actions.sure', { action });
  return (
    <fieldset className="row ask">
      <legend>{question}</legend>
      <button type="button" onClick={onYes}>
        {t('actions.yes')}
      </button>
      <button type="button" onClick={onNo}>
        {t('actions.no')}
      </button>
    </fieldset>
  );
}
