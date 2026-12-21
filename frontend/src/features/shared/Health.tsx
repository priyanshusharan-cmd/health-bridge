import { Medications } from './Medications';
import { Allergies } from './Allergies';
import { Readings } from './Readings';

export function HealthPage({ pid }: { pid: string }) {
  return (
    <div className="stack-lg">
      <Medications pid={pid} />
      <Allergies pid={pid} />
      <Readings pid={pid} />
    </div>
  );
}
