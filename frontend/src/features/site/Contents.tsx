import { useEffect, useState } from 'react';

export interface ContentsItem {
  id: string;
  title: string;
  /** How much there is to read; sets the height of the block. */
  words: number;
}

function useSectionInView(ids: string[]) {
  const [current, setCurrent] = useState(ids[0]);
  const key = ids.join(' ');
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const entered = entries.find((e) => e.isIntersecting);
        if (entered) setCurrent(entered.target.id);
      },
      { rootMargin: '-15% 0px -75% 0px' },
    );
    for (const id of key.split(' ')) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [key]);
  return current;
}

/** Contents drawn as a score: each block is as tall as its section is long, and the one in view is filled. */
export function Contents({ items }: { items: ContentsItem[] }) {
  const current = useSectionInView(items.map((i) => i.id));
  return (
    <nav className="contents" aria-label="On this page">
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`} aria-current={item.id === current ? 'true' : undefined}>
              <i
                className={item.id === current ? 'fill-done' : 'fill-none'}
                style={{ height: Math.max(20, Math.min(72, Math.round(item.words * 0.38))) }}
                aria-hidden="true"
              />
              <span>{item.title}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
