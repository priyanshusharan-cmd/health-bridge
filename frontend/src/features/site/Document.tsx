import { ErrorState, Skeleton } from '../../components/ui';
import { day } from '../../lib/format';
import { useSite, type Site } from '../../lib/site';
import { useTitle } from '../../lib/useTitle';
import { Contents } from './Contents';
import { privacy } from './content/privacy';
import { terms } from './content/terms';
import { sectionWords, type DocumentText } from './content/types';
import { Blocks } from './RichText';

function DocumentPage({ write, title }: { write: (site: Site) => DocumentText; title: string }) {
  const { data: site, error, refetch } = useSite();
  useTitle(title);
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!site) return <Skeleton lines={8} />;
  const text = write(site);
  return (
    <div className="document">
      <Contents items={text.sections.map((s) => ({ id: s.id, title: s.title, words: sectionWords(s) }))} />
      <article className="prose">
        <h1>{text.title}</h1>
        <p className="muted">Last updated {day(site.policies_updated, { year: true })}</p>
        <p className="lede">{text.intro}</p>
        <section className="summary" aria-labelledby="summary">
          <h2 id="summary">In short</h2>
          <ul>
            {text.summary.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
        {text.sections.map((s, i) => (
          <section key={s.id} id={s.id}>
            <h2>
              {i + 1}. {s.title}
            </h2>
            <Blocks blocks={s.body} />
          </section>
        ))}
      </article>
    </div>
  );
}

export function Terms() {
  return <DocumentPage write={terms} title="Terms and Conditions" />;
}

export function Privacy() {
  return <DocumentPage write={privacy} title="Privacy Policy" />;
}
