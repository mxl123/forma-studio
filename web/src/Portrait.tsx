// Drawings only identify the fictional people in the local sample.
const visitors = {
  访客: ['#ffe7ad', '#2b4a3b', '#fff2c6', '#303432'],
  林予安: ['#f9c8b4', '#33312a', '#fee0bf', '#35533f'],
  许知夏: ['#e4c6f6', '#523023', '#ffdbbc', '#e93f6e'],
  周远: ['#cae9d4', '#242323', '#f7be94', '#eee6ce'],
  陈序: ['#bddaf8', '#36332c', '#fee0bd', '#6876a9'],
}

export function Portrait({ name }: { name: string }) {
  if (!Object.hasOwn(visitors, name)) return null
  const [bg, hair, skin, shirt] = visitors[name as keyof typeof visitors]
  const long = name === '许知夏' || name === '林予安'
  const glasses = name === '周远' || name === '陈序'
  return (
    <svg className="portrait" aria-hidden viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="20" fill={bg} />
      <g transform={name === '林予安' ? 'rotate(-8 20 20)' : 'rotate(6 20 20)'}>
        {long && <path d="M7 21Q7 5 20 5T33 21Q34 25 36 29Q29 36 19 36Q5 36 4 29Z" fill={hair} />}
        {name === '许知夏' && <circle cx="12" cy="7" r="6" fill={hair} />}
        <path d="M3 45Q4 31 19 31Q35 31 37 45Z" fill={shirt} />
        <path d="M16 26h8v6q-4 5-8 0Z" fill={skin} />
        <rect x="9" y="7" width="22" height="24" rx="11" fill={skin} />
        <rect x="7" y="18" width="26" height="6" rx="3" fill={skin} />
        {long ? (
          <path d="M8 21Q6 4 20 5Q33 4 32 23Q28 19 25 12Q20 18 10 18Z" fill={hair} />
        ) : (
          <path
            d="M9 20Q3 13 10 10Q10 5 15 6Q17 1 23 5Q30 3 30 9Q35 12 31 20L27 14Q23 17 20 13Q16 16 12 14Z"
            fill={hair}
          />
        )}
        {name === '陈序' && <path d="M7 15C7 0 31 0 32 14L36 16L9 16Z" fill="#ec783c" />}
        {name === '林予安' && <path d="M8 13Q12 4 23 6" stroke="#fd6a77" strokeWidth="2.5" fill="none" />}
        <g fill="#302520">
          <ellipse cx="16" cy="20" rx="1.1" ry="1.6" />
          <ellipse cx="24" cy="20" rx="1.1" ry="1.6" />
        </g>
        <g fill="none" stroke="#302520" strokeWidth="1.15" strokeLinecap="round">
          <path d="M18 25Q20 27 22 25" />
          {glasses && (
            <>
              <circle cx="15" cy="20" r="4" />
              <circle cx="25" cy="20" r="4" />
              <path d="M19 20h2" />
            </>
          )}
        </g>
      </g>
    </svg>
  )
}
