import { useState } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import groups from '../docs/guides.json'
import { Modal } from './Modal'

const screenshots = import.meta.glob<string>('../docs/screenshots/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

const pages = import.meta.glob<string>('../docs/guides/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
})

// Follow the website's topic order, skipping installation and external references.
const topics = groups
  .flatMap((group) => group.items)
  .flatMap((slug) => {
    if (typeof slug !== 'string' || slug === 'guides/install') return []
    const page = pages[`../docs/${slug}.md`]
    const metadata = page.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0] ?? ''
    const body = page.slice(metadata.length)
    const title = metadata.match(/^title: (.+)$/m)?.[1] ?? slug
    return [{ title, text: '## ' + title + '\n\n' + body.replace(/^## /gm, '### ') }]
  })

export default function WritersGuide({ close }: { close: () => void }) {
  const [query, search] = useState('')
  const [selected, select] = useState('')
  const matches = topics.filter((topic) => topic.text.toLowerCase().includes(query.trim().toLowerCase()))
  const topic = matches.find((entry) => entry.title === selected) ?? matches[0]
  return (
    <Modal id="writers-guide" aria-label="Writer’s Guide" onCancel={close}>
      <div className="guide-heading">
        <h2>Writer’s Guide</h2>
        <button onClick={close}>Done</button>
      </div>
      <div className="guide-tools">
        <input
          autoFocus
          type="search"
          aria-label="Search guide"
          placeholder="Search guide…"
          value={query}
          onChange={(event) => {
            search(event.target.value)
            select('')
          }}
        />
        <select
          aria-label="Guide topic"
          disabled={!topic}
          value={topic?.title ?? ''}
          onChange={(event) => select(event.target.value)}
        >
          {matches.map((entry) => (
            <option key={entry.title}>{entry.title}</option>
          ))}
        </select>
      </div>
      {topic ? (
        <article key={topic.title} tabIndex={0}>
          <Markdown
            remarkPlugins={[gfm]}
            components={{
              img: ({ src, alt }) => (
                <img src={screenshots['../docs/' + src?.replace(/^\.\.\//, '')]} alt={alt} />
              ),
              // Keep the desktop webview on the manuscript. External references are copyable.
              a: ({ href, children }) => (
                <>
                  {children}{' '}
                  <code>
                    {href?.startsWith('/threadmark/')
                      ? 'https://christopherscottdenny.github.io' + href
                      : href}
                  </code>
                </>
              ),
            }}
          >
            {topic.text}
          </Markdown>
        </article>
      ) : (
        <p role="status">No topics found. Try another keyword.</p>
      )}
    </Modal>
  )
}
