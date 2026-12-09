import React from 'react';
import Accordion from 'react-bootstrap/Accordion';
import { useTranslation } from 'react-i18next';
import PostLike from '@/components/posts/PostLike';
import { createHeadingSlugger, slugifyHeading } from '@/lib/markdownHeadings';

type TocItem = {
  id: string;
  text: string;
  level: 2 | 3;
};

export const areTocItemsEqual = (left: TocItem[], right: TocItem[]) => {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (
      left[index]?.id !== right[index]?.id ||
      left[index]?.text !== right[index]?.text ||
      left[index]?.level !== right[index]?.level
    ) {
      return false;
    }
  }

  return true;
};

export const slugify = (value: string) => {
  return slugifyHeading(value);
};

export const createSlugger = () => {
  return createHeadingSlugger();
};

export const getScrollBehavior = (): ScrollBehavior => {
  if (typeof globalThis.window?.matchMedia !== 'function') {
    return 'smooth';
  }

  return globalThis.window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
};

export const shouldIncludeTocHeading = (heading: HTMLElement) => {
  return !heading.closest('.post-toc') && !heading.closest('.tab-content') && !heading.closest('.tab-pane');
};

export const buildTocItems = (root: HTMLElement) => {
  const headings = Array.from(root.querySelectorAll<HTMLElement>('h2, h3')).filter(shouldIncludeTocHeading);
  if (headings.length === 0) {
    return [];
  }

  const slug = createSlugger();
  const tocItems: TocItem[] = [];
  const usedIds = new Set<string>();

  for (const heading of headings) {
    const text = (heading.textContent ?? '').trim();
    if (!text) {
      continue;
    }

    if (!heading.id || usedIds.has(heading.id)) {
      let candidate = slug(text);
      while (usedIds.has(candidate)) candidate = slug(text);
      heading.id = candidate;
    }
    usedIds.add(heading.id);

    const level = heading.tagName.toUpperCase() === 'H3' ? 3 : 2;
    tocItems.push({ id: heading.id, text, level });
  }

  return tocItems;
};

export const resolveActiveTocItemId = (previous: string | null, tocItems: readonly TocItem[]) => {
  if (tocItems.length === 0) {
    return null;
  }

  if (previous && tocItems.some(item => item.id === previous)) {
    return previous;
  }

  return tocItems[0]?.id ?? null;
};

interface PostTocProps {
  postId: string;
  content: string;
  rootRef: React.RefObject<HTMLElement | null>;
  initialLikes?: number;
  skipLikeFetch?: boolean;
  likeLoading?: boolean;
}

export default function PostToc({
  postId,
  content,
  rootRef,
  initialLikes,
  skipLikeFetch = false,
  likeLoading = false,
}: Readonly<PostTocProps>) {
  const { t } = useTranslation('post');
  const [items, setItems] = React.useState<TocItem[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      setItems([]);
      setActiveId(null);
      return;
    }

    const updateTocItems = () => {
      const tocItems = buildTocItems(root);
      if (tocItems.length === 0) {
        setItems(previous => (previous.length === 0 ? previous : []));
        setActiveId(null);
        return;
      }

      setItems(previous => (areTocItemsEqual(previous, tocItems) ? previous : tocItems));
      setActiveId(previous => resolveActiveTocItemId(previous, tocItems));
    };

    updateTocItems();

    if (!('MutationObserver' in globalThis)) {
      return;
    }

    const observer = new MutationObserver(updateTocItems);
    observer.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
    };
  }, [content, rootRef]);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || items.length === 0) {
      setActiveId(null);
      return;
    }

    const getHeadingElements = () =>
      items
        .map(item => document.getElementById(item.id))
        .filter((element): element is HTMLElement => !!element && root.contains(element));

    const updateActiveHeading = () => {
      const headingElements = getHeadingElements();
      if (headingElements.length === 0) {
        setActiveId(null);
        return;
      }

      const stickyOffset = 128;
      let currentId = headingElements[0].id;

      for (const heading of headingElements) {
        if (heading.getBoundingClientRect().top <= stickyOffset) {
          currentId = heading.id;
        } else {
          break;
        }
      }

      setActiveId(previous => (previous === currentId ? previous : currentId));
    };

    let observer: IntersectionObserver | null = null;
    let observedHeadings: HTMLElement[] = [];
    if ('IntersectionObserver' in globalThis) {
      observer = new IntersectionObserver(updateActiveHeading, {
        root: null,
        rootMargin: '-128px 0px -55% 0px',
        threshold: [0, 1],
      });
    }

    const syncObservedHeadings = () => {
      const headingElements = getHeadingElements();
      if (
        headingElements.length === observedHeadings.length &&
        headingElements.every((heading, index) => heading === observedHeadings[index])
      ) {
        updateActiveHeading();
        return;
      }

      observer?.disconnect();
      observedHeadings = headingElements;
      observedHeadings.forEach(heading => observer?.observe(heading));
      updateActiveHeading();
    };

    syncObservedHeadings();

    let contentObserver: MutationObserver | null = null;
    if ('MutationObserver' in globalThis) {
      contentObserver = new MutationObserver(syncObservedHeadings);
      contentObserver.observe(root, { childList: true, subtree: true });
    }

    globalThis.window?.addEventListener('scroll', updateActiveHeading, { passive: true });
    globalThis.window?.addEventListener('resize', updateActiveHeading);

    return () => {
      observer?.disconnect();
      contentObserver?.disconnect();
      globalThis.window?.removeEventListener('scroll', updateActiveHeading);
      globalThis.window?.removeEventListener('resize', updateActiveHeading);
    };
  }, [items, rootRef]);

  const tocTitle = t('post.tocTitle');

  return (
    <div className="post-toc mb-4">
      {items.length > 0 && (
        <Accordion defaultActiveKey="0">
          <Accordion.Item eventKey="0">
            <Accordion.Header>{tocTitle}</Accordion.Header>
            <Accordion.Body>
              <nav aria-label={tocTitle}>
                <ul className="list-unstyled mb-0">
                  {items.map(item => {
                    return (
                      <li key={item.id}>
                        <a
                          href={`#${item.id}`}
                          className={`post-toc-link d-block${item.level === 3 ? ' is-level-3' : ''}${activeId === item.id ? ' is-active' : ''}`}
                          aria-current={activeId === item.id ? 'location' : undefined}
                          onClick={e => {
                            e.preventDefault();
                            const root = rootRef.current;
                            const el = document.getElementById(item.id);
                            if (root && el && !root.contains(el)) return;
                            if (!el) return;

                            setActiveId(item.id);
                            el.scrollIntoView({ behavior: getScrollBehavior(), block: 'start' });
                            globalThis.window?.history.pushState(null, '', `#${item.id}`);
                          }}
                        >
                          {item.text}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </Accordion.Body>
          </Accordion.Item>
        </Accordion>
      )}
      <PostLike
        postId={postId}
        initialLikes={initialLikes}
        skipInitialFetch={skipLikeFetch}
        initialLoading={likeLoading}
      />
    </div>
  );
}
