import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ErrorState, Input, Skeleton } from '../../components/ui';
import { useSite } from '../../lib/site';
import { useTitle } from '../../lib/useTitle';
import { help, type Topic } from './content/help';
import { RichText } from './RichText';

function matching(topics: Topic[], search: string): Topic[] {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return topics;
  return topics
    .map((t) => ({
      ...t,
      questions: t.questions.filter((q) => {
        const text = `${t.title} ${q.q} ${q.a.join(' ')}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((t) => t.questions.length);
}

export function Help() {
  const { data: site, error, refetch } = useSite();
  const [search, setSearch] = useState('');
  const topics = useMemo(() => (site ? help(site) : []), [site]);
  useTitle('Help');
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!site) return <Skeleton lines={8} />;
  const found = matching(topics, search);
  return (
    <div className="help">
      <header className="site-title">
        <h1>Help</h1>
        <div className="help-search">
          <Search size={18} aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search help"
            placeholder="Search, for example “recovery code”"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </header>
      <div aria-live="polite">
        {found.map((topic) => (
          <section key={topic.id} id={topic.id} className="help-topic">
            <h2>{topic.title}</h2>
            <div>
              {topic.questions.map((question) => (
                <details key={question.q} open={search.trim().length > 2 || undefined}>
                  <summary>{question.q}</summary>
                  {question.a.map((text) => (
                    <p key={text}>
                      <RichText text={text} />
                    </p>
                  ))}
                </details>
              ))}
            </div>
          </section>
        ))}
        {!found.length ? <p className="muted">No help topic matches “{search}”.</p> : null}
      </div>
      <p className="help-more">
        Need something else? <Link to="/contact">Contact us</Link>
      </p>
    </div>
  );
}
