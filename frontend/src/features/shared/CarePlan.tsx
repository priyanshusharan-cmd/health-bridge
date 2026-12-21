import { useSearchParams } from 'react-router';
import { Button } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { Instructions } from './Instructions';
import { Composer } from './InstructionComposer';
import { Tasks } from './Tasks';

export function CarePlanPage({ pid }: { pid: string }) {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const composing = params.get('compose') === '1';
  const setComposing = (on: boolean) => setParams(on ? { compose: '1' } : {}, { replace: true });
  return (
    <div className="stack-lg">
      {user.role === 'clinician' ? (
        <div className="spread">
          <span className="small muted">
            Instructions are versioned. The patient always sees the current one, and earlier versions stay on record.
          </span>
          <Button variant="primary" onClick={() => setComposing(true)}>
            Write instructions
          </Button>
        </div>
      ) : null}
      <Instructions pid={pid} />
      <Tasks pid={pid} />
      {composing ? <Composer pid={pid} onClose={() => setComposing(false)} /> : null}
    </div>
  );
}
