import { useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { assetURL } from './assets'
import { Modal } from './ui'

function Picture({ src, alt }: { src?: string; alt?: string }) {
  const url = src?.startsWith('/api/projects/') || src?.startsWith('/images/') ? assetURL(src) : undefined
  const [full, show] = useState(false)
  const [failed, fail] = useState('')
  if (!url || url === failed) return <span className="muted">[无法显示图片 · {alt || '请重新上传'}]</span>
  return (
    <>
      <button className="doc-picture" type="button" onClick={() => show(true)} title="查看大图">
        <img loading="lazy" onError={() => fail(url)} alt={alt || '文档图片'} src={url} />
      </button>
      {full &&
        createPortal(
          <Modal title={alt || '查看大图'} close={() => show(false)} wide>
            <div className="picture-full">
              <img src={url} alt={alt} />
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}

const components = { img: Picture }
export default function Rendered({ value, openPage }: { value: string; openPage?: (id: string) => void }) {
  return (
    <article className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          ...components,
          a: ({ href, children }) =>
            href?.startsWith('#page/') && openPage ? (
              <button className="page-link" onClick={() => openPage(href.slice(6))}>
                {children}
              </button>
            ) : href && /^https?:\/\//i.test(href) ? (
              <a target="_blank" rel="noreferrer noopener" href={href}>
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {value || '还没有需求内容。'}
      </Markdown>
    </article>
  )
}
