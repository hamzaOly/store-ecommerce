import { useStaffLocale } from './locale';
import { STAFF_MESSAGES, type StaffKey } from './messages';

export function useLabel(): (code: string) => string {
  const { t } = useStaffLocale();
  return (code) => {
    const key = `status.${code}`;
    return key in STAFF_MESSAGES.en ? t(key as StaffKey) : code;
  };
}
