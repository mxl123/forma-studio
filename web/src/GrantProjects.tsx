import { useState } from 'react'
import { roles, type Role } from './core'
import { filterGrants, projectGrantLimit, toggleProject, type GrantProject } from './projectGrants'
import './grantProjects.css'

type GrantProjectsProps = {
  projects: GrantProject[]
  selected: string[]
  current?: string
  disabled: boolean
  onChange: (ids: string[]) => void
}

export function GrantProjects({ projects, selected, current, disabled, onChange }: GrantProjectsProps) {
  const [query, search] = useState('')
  const [review, setReview] = useState(false)
  const many = projects.length > 4
  const reviewing = many && review && selected.length > 0
  const rows = filterGrants(projects, selected, many ? query : '', reviewing)
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const p of projects) {
    if (titles.has(p.title)) duplicates.add(p.title)
    titles.add(p.title)
  }

  return (
    <div className="grant-projects" role="group" aria-label="授权项目">
      <div className="row">
        <span>
          授权项目
          {projects.length > 1 && (
            <small aria-live="polite">
              已选 {selected.length} 个
              {projects.length > projectGrantLimit && ' · 最多 ' + projectGrantLimit + ' 个'}
            </small>
          )}
        </span>
        {many && (
          <button
            type="button"
            className="plain"
            disabled={disabled || !selected.length}
            onClick={() => {
              search('')
              setReview(!reviewing)
            }}
          >
            {reviewing ? '查看全部' : '只看已选'}
          </button>
        )}
      </div>
      <div className="grant-options">
        {many && !reviewing && (
          <input
            type="search"
            aria-label="搜索授权项目"
            placeholder="搜索项目名称或 ID"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
        )}
        <div className="grant-rows" key={reviewing ? 'selected' : query}>
          {rows.map((p) => {
            const checked = selected.includes(p.id)
            const fixed = p.id === current
            const locked = disabled || fixed || (!checked && selected.length >= projectGrantLimit)
            return (
              <label key={p.id} title={p.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={locked}
                  onChange={() => {
                    const next = toggleProject(selected, p.id, current)
                    if (!next.length) setReview(false)
                    onChange(next)
                  }}
                />
                <span className="fill">
                  <bdi>{p.title}</bdi>
                  {duplicates.has(p.title) && <small>{p.id}</small>}
                </span>
                <small>
                  {fixed ? '当前 · ' : ''}
                  {roles[p.role as Role] ?? p.role}
                  {p.note && ' · ' + p.note}
                </small>
              </label>
            )
          })}
          {!rows.length && <small>未找到匹配的项目</small>}
        </div>
      </div>
      {selected.length > 1 && <small>所选项目共用权限和有效期，AI 可在项目间引用内容。</small>}
    </div>
  )
}
