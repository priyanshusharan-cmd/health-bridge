import { RecordsPage } from '@/features/records/RecordsPage';
import { useUser } from '@/lib/auth';
import { keys, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Screen } from '@/ui';

export default function MyRecords() {
  const { id } = useUser();
  const refresh = useRefresh(keys.area(id, 'records'));
  return (
    <Screen title="Records" sub="Reports, prescriptions and scans" corner={<Corner />} onRefresh={refresh}>
      <RecordsPage pid={id} />
    </Screen>
  );
}
