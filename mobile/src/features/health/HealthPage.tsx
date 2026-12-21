import { AllergyList } from './AllergyList';
import { Medicines } from './Medicines';
import { Readings } from './Readings';

export function HealthPage({ pid }: { pid: string }) {
  return (
    <>
      <Medicines pid={pid} />
      <AllergyList pid={pid} />
      <Readings pid={pid} />
    </>
  );
}
